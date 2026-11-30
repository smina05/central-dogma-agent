export const stages = [
  { name: '참여', missions: [{ id: 0, title: '세포 공장에 입사하기' }] },
  { name: '탐색', missions: [{ id: 1, title: 'DNA 설계도 읽기' }, { id: 2, title: 'mRNA로 옮겨 쓰기' }] },
  { name: '설명', missions: [{ id: 3, title: '코돈 해독하기' }] },
  { name: '정교화', missions: [{ id: 4, title: '단백질 조립하기' }, { id: 5, title: '한 글자가 바뀐다면?' }] },
  { name: '평가', missions: [{ id: 6, title: '신입 사원 최종 점검' }] },
];

export const limits = { files: 3, fileBytes: 5 * 1024 ** 2, totalBytes: 12 * 1024 ** 2, messageChars: 4000 };

export const attachmentTypes = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
  pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  txt: 'text/plain', md: 'text/markdown',
};
