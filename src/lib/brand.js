export const PRODUCT_NAME = 'Ethiccraft-Quiz';

export const normalizeGameTitle = (title) => {
  const value = typeof title === 'string' ? title.trim() : '';
  if (!value || /^(quizlive|ethic{1,2}raft-quiz)$/i.test(value)) {
    return PRODUCT_NAME;
  }
  return value;
};
