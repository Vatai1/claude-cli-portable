// Заглушка внутреннего нативного модуля: работает через публичный sharp из npm.
import sharpImport from 'sharp';
export const sharp = sharpImport;
export default sharpImport;
export function getNativeModule(): null {
  return null; // clipboard-функции недоступны, вызовы защищены ?. в исходнике
}
