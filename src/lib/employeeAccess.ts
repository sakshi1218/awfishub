import type { DocumentRecord, Employee } from '@/types';

export const EMPLOYEE_DOCUMENT_UPLOAD_CATEGORIES: DocumentRecord['category'][] = [
  'Employee documents',
  'Course documents',
];

export function canEmployeeViewDocument(employee: Employee, document: DocumentRecord) {
  if (document.classification === 'Chairperson Confidential') return false;
  if (document.owner === employee.name) return true;
  if (document.classification === 'Public Internal') return true;
  if (document.classification !== 'Department Only') return false;

  const relatedModule = document.relatedModule.toLowerCase();
  return (
    relatedModule.includes(employee.department.toLowerCase()) ||
    relatedModule.includes(employee.team.toLowerCase())
  );
}

export function canEmployeeUploadDocumentCategory(category: DocumentRecord['category']) {
  return EMPLOYEE_DOCUMENT_UPLOAD_CATEGORIES.includes(category);
}
