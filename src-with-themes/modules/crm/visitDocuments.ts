import type { VisitDocument } from '@/data/mock/salesCRM';

export function readVisitDocument(file: File): Promise<VisitDocument> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('The selected file could not be read.'));
        return;
      }

      resolve({
        id: `${file.name}-${file.lastModified}-${Math.random().toString(36).slice(2)}`,
        name: file.name,
        type: file.type || 'application/octet-stream',
        size: file.size,
        dataUrl: reader.result,
      });
    };
    reader.onerror = () => reject(new Error(`Could not read ${file.name}. Please try selecting it again.`));
    reader.onabort = () => reject(new Error(`Reading ${file.name} was interrupted. Please try again.`));
    reader.readAsDataURL(file);
  });
}
