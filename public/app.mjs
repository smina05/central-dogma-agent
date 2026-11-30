import { attachmentTypes, limits, stages } from './shared.mjs';

const byId = id => document.getElementById(id);
const transcript = byId('messages');
const scrollArea = byId('chat-scroll');
const input = byId('message');
const attachments = byId('attachments');
const feedback = byId('feedback');
const join = byId('join');
const exportButton = byId('export');
const welcome = {
  role: 'assistant',
  text: '세포 공장에 온 것을 환영합니다! 저는 공장장입니다. 오늘부터 여러분은 우리 공장의 신입 사원이에요. 준비되면 [입사하기]를 눌러 주세요.',
};
const greeting = '안녕하세요, 오늘 입사한 신입 사원입니다.';
const conceptPrefix = '[개념 질문]';
const stageTag = /^\s*(?:\*\*)?\[\s*(참여|탐색|설명|정교화|평가)[ \t]*(?:\|[ \t]*([^\]\r\n]*))?\](?:\*\*)?[ \t]*(?:\r?\n)?/;
const browserKey = 'central-dogma:browser:v1';
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function getBrowserId() {
  const fresh = crypto.randomUUID();
  try {
    const saved = localStorage.getItem(browserKey);
    if (saved && uuidPattern.test(saved)) return saved;
    localStorage.setItem(browserKey, fresh);
  } catch {
    // The lesson can run in memory when browser storage is disabled.
  }
  return fresh;
}

let sessionId = getBrowserId();

function transcriptKey() {
  return 'central-dogma:transcript:v1:' + sessionId;
}

function storedTranscript() {
  try {
    const stored = JSON.parse(localStorage.getItem(transcriptKey()) ?? '[]');
    if (Array.isArray(stored) && stored.every(item =>
      ['assistant', 'student'].includes(item?.role) && typeof item.text === 'string' &&
      (item.attachments === undefined || Array.isArray(item.attachments) && item.attachments.every(name => typeof name === 'string')))) return stored;
  } catch {
    // Recover from storage restrictions or invalid saved data.
  }
  return [];
}

let messages = storedTranscript();
let queued = [];
let busy = false;
let exporting = false;
let attemptedJoin = false;
let pendingMessage = null;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function lessonTag(text) {
  const match = stageTag.exec(text);
  if (!match) return null;
  const stageIndex = stages.findIndex(stage => stage.name === match[1]);
  const { name, missions } = stages[stageIndex];
  const number = match[2]?.match(/^미션\s*([0-6])(?:\D|$)/)?.[1];
  // An unnumbered stage is identified by its stage name, including in saved replies.
  const missionIndex = missions.findIndex(mission => mission.id === null || mission.id === Number(number));
  if (missionIndex < 0) return null;
  const mission = missions[missionIndex];
  const label = mission.id === null ? mission.title : '미션 ' + mission.id;
  return { stageIndex, missionIndex, length: match[0].length, label: name + ' · ' + label };
}

function updateProgress() {
  const current = messages.filter(message => message.role === 'assistant')
    .map(message => lessonTag(message.text)).findLast(Boolean) ?? { stageIndex: 0, missionIndex: 0 };
  const currentMission = stages[current.stageIndex].missions[current.missionIndex];
  byId('mission-count').textContent = '현재 ' + (currentMission.id === null ? currentMission.title : '미션 ' + currentMission.id);
  byId('stages').replaceChildren(...stages.map((stage, index) => {
    const item = element('li', 'stage');
    item.dataset.state = index === current.stageIndex ? 'current' : index < current.stageIndex ? 'past' : 'next';
    if (index === current.stageIndex) item.setAttribute('aria-current', 'step');
    const label = element('span', 'stage-label');
    const marker = element('span', 'stage-marker', index < current.stageIndex ? '✓' : index + 1);
    marker.setAttribute('aria-hidden', 'true');
    label.append(marker, stage.name);
    item.append(label);
    return item;
  }));
  byId('missions').replaceChildren(...stages.map((stage, stageIndex) => {
    const group = element('section', 'mission-group');
    const list = element('ol');
    for (const [missionIndex, mission] of stage.missions.entries()) {
      const isCurrent = stageIndex === current.stageIndex && missionIndex === current.missionIndex;
      const isPast = stageIndex < current.stageIndex ||
        (stageIndex === current.stageIndex && missionIndex < current.missionIndex);
      const item = element('li', 'mission');
      item.dataset.state = isCurrent ? 'current' : isPast ? 'past' : 'next';
      if (isCurrent) item.setAttribute('aria-current', 'step');
      if (mission.id !== null) item.append(element('span', 'mission-number', '미션 ' + mission.id));
      item.append(element('span', '', mission.title));
      const status = element('span', 'mission-status', isCurrent ? '●' : isPast ? '✓' : '');
      status.setAttribute('aria-hidden', 'true');
      item.append(status);
      list.append(item);
    }
    group.append(element('h3', '', stage.name), list);
    return group;
  }));
  const panel = byId('missions');
  const selected = panel.querySelector('[aria-current="step"]');
  if (selected && panel.scrollWidth > panel.clientWidth) {
    const area = panel.getBoundingClientRect();
    const row = selected.getBoundingClientRect();
    if (row.left < area.left || row.right > area.right) panel.scrollLeft += row.left - area.left - 8;
  }
}

function formatReply(node, text) {
  // Interpret only simple inline emphasis and code. Leave all model-supplied HTML as text.
  const parts = text.split(/(\*\*[^*\n]+\*\*|\x60[^\x60\n]+\x60)/g);
  for (const part of parts) {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) node.append(element('strong', '', part.slice(2, -2)));
    else if (part.length > 2 && part.charCodeAt(0) === 96 && part.charCodeAt(part.length - 1) === 96) node.append(element('code', '', part.slice(1, -1)));
    else node.append(part);
  }
}

function renderMessage(message) {
  const isStudent = message.role === 'student';
  const row = element('article', 'message-row ' + message.role);
  if (!isStudent) {
    const avatar = element('span', 'avatar', '▥');
    avatar.setAttribute('aria-hidden', 'true');
    row.append(avatar);
  }
  const tag = isStudent ? null : lessonTag(message.text);
  const body = element('div', 'bubble');
  if (tag) body.append(element('span', 'message-tag', tag.label));
  const text = element('p', 'bubble-text');
  const content = message.text.slice(tag?.length ?? 0);
  if (isStudent) text.textContent = content;
  else formatReply(text, content);
  body.append(text);
  if (message.attachments?.length) {
    const list = element('ul', 'sent-files');
    list.append(...message.attachments.map(name => element('li', '', name)));
    body.append(list);
  }
  row.append(element('div', 'sender', isStudent ? '나 · 신입 사원' : '공장장 AI'), body);
  return row;
}

function updateControls() {
  const started = messages.length > 0;
  byId('join-area').hidden = started || busy;
  byId('pending').hidden = !busy;
  input.disabled = !started || busy;
  input.placeholder = started ? '공장장에게 답하거나 궁금한 점을 입력하세요.' : '입사하기를 눌러 대화를 시작하세요.';
  byId('attach').disabled = !started || busy;
  const canSend = started && !busy && (input.value.trim() || queued.length > 0);
  byId('send').disabled = !canSend;
  byId('concept').disabled = !canSend;
  exportButton.disabled = !started || exporting;
}

function setFeedback(message = '') {
  feedback.textContent = message;
  feedback.hidden = !message;
}

function clearQueuedFiles() {
  for (const entry of queued) if (entry.preview) URL.revokeObjectURL(entry.preview);
  queued = [];
}

function switchSession(nextId) {
  try { localStorage.removeItem(transcriptKey()); }
  catch { /* The on-screen session can still be reset. */ }
  sessionId = nextId;
  messages = storedTranscript();
  busy = false;
  exporting = false;
  attemptedJoin = false;
  pendingMessage = null;
  input.value = '';
  byId('files').value = '';
  clearQueuedFiles();
  setFeedback();
  renderAttachments();
  updateConversation({ changed: true });
  scrollArea.scrollTop = 0;
}

function updateConversation({ changed = false, scroll = false } = {}) {
  if (changed) {
    transcript.replaceChildren(renderMessage(welcome), ...messages.map(renderMessage));
    updateProgress();
  }
  if (pendingMessage) transcript.append(renderMessage(pendingMessage));
  byId('join').firstChild.textContent = attemptedJoin ? '다시 보내기 ' : '입사하기 ';
  updateControls();
  if (scroll) scrollArea.scrollTop = scrollArea.scrollHeight;
}

function attachmentType(file) {
  const extension = file.name.toLowerCase().split('.').at(-1);
  return Object.hasOwn(attachmentTypes, extension) ? attachmentTypes[extension] : '';
}

function renderAttachments() {
  attachments.hidden = !queued.length;
  attachments.replaceChildren(...queued.map(entry => {
    const item = element('li', 'attachment');
    if (entry.preview) {
      const image = element('img');
      image.src = entry.preview;
      image.alt = '';
      item.append(image);
    }
    item.append(element('span', 'attachment-name', entry.file.name));
    const remove = element('button', '', '×');
    remove.type = 'button';
    remove.disabled = busy;
    remove.setAttribute('aria-label', entry.file.name + ' 첨부 취소');
    remove.addEventListener('click', () => {
      queued = queued.filter(candidate => candidate !== entry);
      if (entry.preview) URL.revokeObjectURL(entry.preview);
      renderAttachments();
      updateControls();
    });
    item.append(remove);
    return item;
  }));
}

function encodeFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('error', () => reject(Error('첨부 파일을 읽지 못했습니다.')));
    reader.addEventListener('load', () => resolve({ name: file.name, data: String(reader.result).split(',')[1] }));
    reader.readAsDataURL(file);
  });
}

async function ask(kind) {
  const isJoin = kind === 'join';
  if (busy || (isJoin ? messages.length : !messages.length)) return;
  const question = input.value.trim();
  if (!isJoin && !question && !queued.length) return;
  let message = isJoin ? greeting : question || '첨부한 풀이를 읽고 피드백해 주세요.';
  if (kind === 'concept' && !message.startsWith(conceptPrefix)) message = conceptPrefix + ' ' + message;
  const files = isJoin ? [] : queued.map(entry => entry.file);
  const student = { role: 'student', text: message, attachments: files.map(file => file.name) };
  const requestSessionId = sessionId;
  attemptedJoin ||= isJoin;
  busy = true;
  pendingMessage = student;
  setFeedback();
  renderAttachments();
  updateConversation({ scroll: true });
  try {
    const encodedFiles = await Promise.all(files.map(encodeFile));
    if (requestSessionId !== sessionId) return;
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, sessionId: requestSessionId, attachments: encodedFiles }),
    });
    const result = await response.json();
    if (requestSessionId !== sessionId) return;
    if (!response.ok || typeof result.reply !== 'string') throw Error(result.error || '공장장 AI의 응답을 받지 못했습니다.');
    messages.push(student, { role: 'assistant', text: result.reply });
    try { localStorage.setItem(transcriptKey(), JSON.stringify(messages)); }
    catch { setFeedback('이 브라우저에 대화를 저장하지 못했습니다. 페이지를 닫기 전에 DOCX로 내려받을 수 있습니다.'); }
    input.value = '';
    clearQueuedFiles();
  } catch (error) {
    if (requestSessionId !== sessionId) return;
    setFeedback(error instanceof TypeError || error instanceof SyntaxError
      ? '연결이 끊겼습니다. 잠시 후 다시 시도해 주세요.'
      : error.message || '메시지를 보내지 못했습니다.');
  } finally {
    if (requestSessionId === sessionId) {
      busy = false;
      pendingMessage = null;
      renderAttachments();
      updateConversation({ changed: true, scroll: true });
      if (!messages.length) join.focus();
      else input.focus({ preventScroll: true });
    }
  }
}

byId('restart').addEventListener('click', () => {
  if (!window.confirm('지금까지의 대화가 지워집니다. 처음부터 다시 시작할까요?')) return;
  const nextId = crypto.randomUUID();
  try { localStorage.setItem(browserKey, nextId); }
  catch { /* A new session is still available in memory. */ }
  switchSession(nextId);
  join.focus({ preventScroll: true });
});

byId('join').addEventListener('click', () => ask('join'));
byId('composer').addEventListener('submit', event => {
  event.preventDefault();
  ask('normal');
});
input.addEventListener('input', updateControls);
input.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
    event.preventDefault();
    ask('normal');
  }
});
byId('concept').addEventListener('click', () => ask('concept'));
byId('attach').addEventListener('click', () => byId('files').click());
byId('files').addEventListener('change', event => {
  const selected = [...event.target.files];
  event.target.value = '';
  if (!selected.length) return;
  let total = queued.reduce((sum, item) => sum + item.file.size, 0);
  const errors = new Set();
  for (const file of selected) {
    const mime = attachmentType(file);
    if (!mime || file.name.length > 180 || !file.size) {
      errors.add('PNG, JPG, WEBP, PDF, DOCX, TXT, MD 형식의 파일을 첨부할 수 있습니다.');
      continue;
    }
    if (queued.length === limits.files || file.size > limits.fileBytes || total + file.size > limits.totalBytes) {
      errors.add('최대 3개, 파일당 5 MB, 합계 12 MB까지 첨부할 수 있습니다.');
      continue;
    }
    if (queued.some(item => item.file.name === file.name && item.file.size === file.size && item.file.lastModified === file.lastModified)) continue;
    queued.push({ file, preview: mime.startsWith('image/') ? URL.createObjectURL(file) : null });
    total += file.size;
  }
  setFeedback([...errors].join(' '));
  renderAttachments();
  updateControls();
});

exportButton.addEventListener('click', async () => {
  const exportSessionId = sessionId;
  exporting = true;
  updateControls();
  try {
    const response = await fetch('/api/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [welcome, ...messages] }),
    });
    if (!response.ok) throw Error((await response.json()).error);
    const blob = await response.blob();
    if (exportSessionId !== sessionId) return;
    const url = URL.createObjectURL(blob);
    const link = element('a');
    link.href = url;
    link.download = 'central-dogma-chat.docx';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  } catch (error) {
    if (exportSessionId === sessionId) setFeedback(error.message || '대화 파일을 내려받지 못했습니다.');
  } finally {
    if (exportSessionId === sessionId) {
      exporting = false;
      updateControls();
    }
  }
});

function makeCodonTable() {
  const bases = ['U', 'C', 'A', 'G'];
  const translation = 'FFLLSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG';
  const aminoAcids = {
    F: 'Phe', L: 'Leu', S: 'Ser', Y: 'Tyr', C: 'Cys', W: 'Trp', P: 'Pro',
    H: 'His', Q: 'Gln', R: 'Arg', I: 'Ile', M: 'Met', T: 'Thr', N: 'Asn',
    K: 'Lys', V: 'Val', A: 'Ala', D: 'Asp', E: 'Glu', G: 'Gly', '*': '종결',
  };
  const table = element('table', 'codon-table');
  table.setAttribute('aria-label', '표준 유전 암호의 mRNA 코돈 64개');
  const header = table.createTHead().insertRow();
  for (const base of ['첫째＼둘째', ...bases]) {
    const th = element('th', '', base);
    th.scope = 'col';
    header.append(th);
  }
  let index = 0;
  const body = table.createTBody();
  for (const first of bases) {
    const row = body.insertRow();
    const heading = element('th', '', first);
    heading.scope = 'row';
    row.append(heading);
    for (const second of bases) {
      const cell = row.insertCell();
      for (const third of bases) {
        const codon = first + second + third;
        const aminoAcid = translation[index++];
        const line = element('span', 'codon-line' + (codon === 'AUG' ? ' start' : aminoAcid === '*' ? ' stop' : ''));
        line.append(element('code', '', codon), '  ' + aminoAcids[aminoAcid]);
        cell.append(line);
      }
    }
  }
  return table;
}

const codons = byId('codon-dialog');
byId('codon-grid').append(makeCodonTable());
byId('codons').addEventListener('click', () => codons.showModal());
byId('close-codons').addEventListener('click', () => codons.close());
codons.addEventListener('close', () => byId('codons').focus());

window.addEventListener('storage', event => {
  if (event.storageArea !== localStorage) return;
  if (event.key === browserKey) {
    const nextId = localStorage.getItem(browserKey);
    if (nextId && nextId !== sessionId && uuidPattern.test(nextId)) switchSession(nextId);
  } else if (event.key === transcriptKey() && !busy) {
    messages = storedTranscript();
    updateConversation({ changed: true, scroll: true });
  }
});

const connection = byId('connection');
fetch('/api/status').then(response => response.json()).then(status => {
  connection.dataset.state = status.configured ? 'ready' : 'offline';
  connection.textContent = status.configured ? '연동 설정됨' : '연동 설정 필요';
}).catch(() => {
  connection.dataset.state = 'offline';
  connection.textContent = '연결 확인 불가';
});
updateConversation({ changed: true, scroll: messages.length > 0 });
