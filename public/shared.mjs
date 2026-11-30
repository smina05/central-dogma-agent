export const stages = [
  { name: '참여', missions: [{ id: 0, title: '입사 오리엔테이션' }] },
  { name: '탐색', missions: [{ id: 1, title: '설계도 복사(전사)' }, { id: 2, title: '제품 조립(번역)' }] },
  { name: '설명', missions: [{ id: null, title: '정리 단계' }] },
  { name: '정교화', missions: [
    { id: 3, title: '불량품 탐정' },
    { id: 4, title: '실제 사건 파일' },
    { id: 5, title: '신제품 개발' },
    { id: 6, title: '본사 특별 업무(선택)' },
  ] },
  { name: '평가', missions: [{ id: null, title: '마무리 평가' }] },
];

export const limits = { files: 3, fileBytes: 5 * 1024 ** 2, totalBytes: 12 * 1024 ** 2, messageChars: 4000 };

export const attachmentTypes = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
  pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  txt: 'text/plain', md: 'text/markdown',
};
