import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import { attachmentTypes, limits } from './public/shared.mjs';

const files = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/app.mjs': ['app.mjs', 'text/javascript; charset=utf-8'],
  '/shared.mjs': ['shared.mjs', 'text/javascript; charset=utf-8'],
};
const staticFiles = Object.fromEntries(await Promise.all(
  Object.entries(files).map(async ([path, [name, type]]) => [
    path, { type, body: await readFile(new URL('./public/' + name, import.meta.url)) },
  ]),
));

function loadSettings() {
  const address = process.env.ANYTHINGLLM_URL?.trim();
  const slug = process.env.ANYTHINGLLM_WORKSPACE_SLUG?.trim();
  const key = process.env.ANYTHINGLLM_API_KEY?.trim();
  if (!address || !slug || !key) return null;
  try {
    const base = new URL(address);
    if (!['https:', 'http:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) return null;
    if (!/^[\w.-]{1,160}$/.test(slug) || slug === '.' || slug === '..') return null;
    const path = base.pathname.replace(/\/+$/, '').replace(/\/api(?:\/v1)?$/, '');
    base.pathname = path + '/api/v1/workspace/' + encodeURIComponent(slug) + '/chat';
    return { endpoint: base, key };
  } catch {
    return null;
  }
}

const settings = loadSettings();
const activeSessions = new Set();
const requestLimit = Math.ceil(limits.totalBytes / 3) * 4 + 64 * 1024;
const sessionPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const securityHeaders = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' blob:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function send(response, status, body, type = 'application/json; charset=utf-8', headers = {}) {
  response.writeHead(status, {
    ...securityHeaders, 'Content-Type': type, 'Cache-Control': 'no-store', ...headers,
  });
  response.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}

async function readJson(request, maxBytes) {
  if (request.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    throw new HttpError(415, 'JSON 요청만 받을 수 있습니다.');
  }
  if (Number(request.headers['content-length']) > maxBytes) {
    request.resume();
    throw new HttpError(413, '전송할 파일이나 대화 내용이 너무 큽니다.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBytes) {
      request.resume();
      throw new HttpError(413, '전송할 파일이나 대화 내용이 너무 큽니다.');
    }
    chunks.push(chunk);
  }
  try {
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error();
    return input;
  } catch {
    throw new HttpError(400, '요청을 읽을 수 없습니다.');
  }
}

function prepareAttachments(files = []) {
  if (!Array.isArray(files) || files.length > limits.files) {
    throw new HttpError(400, '파일은 한 번에 최대 3개까지 첨부할 수 있습니다.');
  }
  let total = 0;
  return files.map(file => {
    const name = typeof file?.name === 'string' ? file.name.trim() : '';
    const extension = name.toLowerCase().split('.').at(-1);
    const type = Object.hasOwn(attachmentTypes, extension) && attachmentTypes[extension];
    const data = file?.data;
    if (!type || name.length > 180 || /[/\\\x00-\x1f]/.test(name) ||
        typeof data !== 'string' || !data.length || data.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(data)) {
      throw new HttpError(400, '지원되는 사진 또는 문서 파일을 선택해 주세요.');
    }
    const bytes = Buffer.from(data, 'base64');
    if (!bytes.length || bytes.toString('base64') !== data) {
      throw new HttpError(400, '첨부 파일을 다시 선택해 주세요.');
    }
    total += bytes.length;
    if (bytes.length > limits.fileBytes || total > limits.totalBytes) {
      throw new HttpError(413, '파일당 5 MB, 전체 12 MB까지 첨부할 수 있습니다.');
    }
    return {
      name,
      mime: type.startsWith('image/') ? type : 'application/anythingllm-document',
      contentString: 'data:' + type + ';base64,' + data,
    };
  });
}

async function chat(request, response) {
  if (!settings) throw new HttpError(503, '아직 공장장 AI가 연결되지 않았습니다. 선생님에게 알려 주세요.');
  const input = await readJson(request, requestLimit);
  const message = typeof input.message === 'string' ? input.message.trim() : '';
  const sessionId = typeof input.sessionId === 'string' ? input.sessionId.toLowerCase() : '';
  if (!sessionPattern.test(sessionId) || !message || message.length > limits.messageChars) {
    throw new HttpError(400, '메시지를 4,000자 이내로 입력해 주세요. 세션을 읽을 수 없으면 새로고침해 주세요.');
  }
  if (message.toLowerCase().includes('@agent')) {
    throw new HttpError(400, '수업 채팅에서는 에이전트 호출을 사용할 수 없습니다.');
  }
  const attachments = prepareAttachments(input.attachments);
  if (activeSessions.has(sessionId)) throw new HttpError(409, '이 브라우저에서 이미 답변을 기다리고 있습니다.');
  activeSessions.add(sessionId);
  try {
    const upstream = await fetch(settings.endpoint, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + settings.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, mode: 'chat', sessionId, attachments }),
      redirect: 'error',
      signal: AbortSignal.timeout(85_000),
    });
    if (!upstream.ok) {
      console.warn('AnythingLLM chat returned HTTP', upstream.status);
      throw new HttpError(502, '공장장 AI에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.');
    }
    const output = await upstream.json();
    if (output.error || output.type === 'abort' || typeof output.textResponse !== 'string' || !output.textResponse.trim()) {
      throw new HttpError(502, attachments.length
        ? '공장장 AI가 첨부 파일이 포함된 메시지에 응답하지 못했습니다. 파일 없이 보내거나 선생님에게 알려 주세요.'
        : '공장장 AI의 응답을 받지 못했습니다. 잠시 후 다시 시도해 주세요.');
    }
    send(response, 200, { reply: output.textResponse });
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (error.name === 'TimeoutError') throw new HttpError(504, '답변 시간이 길어졌습니다. 잠시 후 다시 시도해 주세요.');
    throw new HttpError(502, '공장장 AI에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.');
  } finally {
    activeSessions.delete(sessionId);
  }
}

function cleanXml(text) {
  return text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '');
}

async function exportDocx(request, response) {
  const { messages } = await readJson(request, 4 * 1024 * 1024);
  if (!Array.isArray(messages) || !messages.length || messages.length > 800) {
    throw new HttpError(400, '다운로드할 대화를 확인해 주세요.');
  }
  const children = [
    new Paragraph({ text: '센트럴 도그마 학습', heading: HeadingLevel.TITLE }),
    new Paragraph({ text: '세포 공장 대화 기록', heading: HeadingLevel.SUBTITLE }),
  ];
  for (const message of messages) {
    if (!['assistant', 'student'].includes(message?.role) || typeof message.text !== 'string' ||
        message.text.length > 80_000 ||
        (message.attachments !== undefined &&
          (!Array.isArray(message.attachments) || message.attachments.length > limits.files ||
            message.attachments.some(name => typeof name !== 'string' || name.length > 180)))) {
      throw new HttpError(400, '대화의 형식을 확인해 주세요.');
    }
    children.push(new Paragraph({
      children: [new TextRun({ text: message.role === 'assistant' ? '공장장 AI' : '나 · 신입 사원', bold: true })],
      spacing: { before: 220, after: 80 },
      keepNext: true,
    }));
    children.push(new Paragraph({
      children: cleanXml(message.text).split(/\r?\n/).map((line, index) => new TextRun({ text: line, break: index ? 1 : 0 })),
      spacing: { after: 100 },
    }));
    if (message.attachments?.length) {
      children.push(new Paragraph('첨부: ' + cleanXml(message.attachments.join(', '))));
    }
  }
  const document = new Document({
    title: '센트럴 도그마 학습 · 대화 기록',
    styles: { default: { document: { run: { font: 'Noto Sans KR', size: 22 } } } },
    sections: [{ children }],
  });
  send(response, 200, await Packer.toBuffer(document),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    { 'Content-Disposition': 'attachment; filename="central-dogma-chat.docx"' });
}

const server = createServer(async (request, response) => {
  try {
    const path = (request.url || '').split('?')[0];
    if (request.method === 'GET' && path === '/health') return send(response, 200, { ok: true });
    if (request.method === 'GET' && path === '/api/status') return send(response, 200, { configured: Boolean(settings) });
    if (request.method === 'GET' && Object.hasOwn(staticFiles, path)) {
      const { body, type } = staticFiles[path];
      return send(response, 200, body, type);
    }
    if (request.method === 'POST' && path === '/api/chat') return await chat(request, response);
    if (request.method === 'POST' && path === '/api/export') return await exportDocx(request, response);
    send(response, 404, { error: '페이지를 찾을 수 없습니다.' });
  } catch (error) {
    if (response.destroyed) return;
    if (error instanceof HttpError) return send(response, error.status, { error: error.message });
    console.error('Request processing failed:', error.name);
    send(response, 500, { error: '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.' });
  }
});

const port = Number(process.env.PORT || 3000);
server.listen(port, '0.0.0.0', () => console.log('Central Dogma Lab listening on http://localhost:' + server.address().port));
