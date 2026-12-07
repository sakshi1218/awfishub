import { DepartmentType } from '@/types';

export interface DepartmentMeta {
  id: string;
  name: DepartmentType;
  code: string;
  leadId: string;
  leadName: string;
  directorId: string;
  directorName: string;
  description: string;
  color: string;
  accent: string;
  kpiRate: number;
  monthlyBudget: number;
}

export const PERMANENT_DEPARTMENTS: DepartmentMeta[] = [
  {
    id: 'DEPT-MEDIA',
    name: 'Media',
    code: 'MEDIA',
    leadId: 'AWF-EMP-006',
    leadName: 'Rohan Kulkarni',
    directorId: 'AWF-EMP-003',
    directorName: 'Rutuja Botre',
    description: 'Podcast production, social media reels, student spotlights, and studio operations.',
    color: 'from-danger to-danger',
    accent: 'bg-danger/15 text-danger border-danger/30',
    kpiRate: 91,
    monthlyBudget: 185000,
  },
  {
    id: 'DEPT-TRAINER',
    name: 'Trainer',
    code: 'TRAIN',
    leadId: 'AWF-EMP-010',
    leadName: 'Amit Verma',
    directorId: 'AWF-EMP-002',
    directorName: 'Anchal Agawane',
    description: 'Technical bootcamps, Capsule/CDAC/MindlyftAI cohorts, and faculty instruction.',
    color: 'from-accent to-accent',
    accent: 'bg-accent-soft text-accent border-accent/30',
    kpiRate: 95,
    monthlyBudget: 320000,
  },
  {
    id: 'DEPT-COUNSELOR',
    name: 'Counselor',
    code: 'COUNS',
    leadId: 'AWF-EMP-012',
    leadName: 'Neha Gupta',
    directorId: 'AWF-EMP-002',
    directorName: 'Anchal Agawane',
    description: 'Career mentorship, student pathway counseling, and enrollment conversion guidance.',
    color: 'from-success to-success',
    accent: 'bg-success/15 text-success border-success/30',
    kpiRate: 89,
    monthlyBudget: 140000,
  },
  {
    id: 'DEPT-TELECALLER',
    name: 'TeleCaller',
    code: 'TELE',
    leadId: 'AWF-EMP-007',
    leadName: 'Priya Sharma',
    directorId: 'AWF-EMP-002',
    directorName: 'Anchal Agawane',
    description: 'Outbound student outreach, lead qualification, and follow-up scheduling.',
    color: 'from-warning to-warning',
    accent: 'bg-warning/15 text-warning border-warning/30',
    kpiRate: 88,
    monthlyBudget: 120000,
  },
  {
    id: 'DEPT-TECH',
    name: 'Technical Team',
    code: 'TECH',
    leadId: 'AWF-EMP-008',
    leadName: 'Tanvi Patil',
    directorId: 'AWF-EMP-004',
    directorName: 'Shubham Jadhav',
    description: 'LMS engineering, assessment runners, internal platforms, and Accounts systems.',
    color: 'from-info to-info',
    accent: 'bg-info/15 text-info border-info/30',
    kpiRate: 96,
    monthlyBudget: 410000,
  },
  {
    id: 'DEPT-SALES',
    name: 'Sales Department',
    code: 'SALES',
    leadId: 'AWF-EMP-009',
    leadName: 'Ritesh Deshmukh',
    directorId: 'AWF-EMP-003',
    directorName: 'Rutuja Botre',
    description: 'Institutional college visits, FDP pitches, MoUs, and Open Market corporate sales.',
    color: 'from-accent to-info',
    accent: 'bg-accent-soft text-accent border-accent/30',
    kpiRate: 92,
    monthlyBudget: 260000,
  },
  {
    id: 'DEPT-INTERNS',
    name: 'Interns',
    code: 'INTERN',
    leadId: 'AWF-EMP-008',
    leadName: 'Tanvi Patil',
    directorId: 'AWF-EMP-003',
    directorName: 'Rutuja Botre',
    description: 'Apprenticeship cohorts, mentored sprint deliverables, and innovation pipeline.',
    color: 'from-success to-success',
    accent: 'bg-success/15 text-success border-success/30',
    kpiRate: 87,
    monthlyBudget: 95000,
  },
  {
    id: 'DEPT-OPS',
    name: 'Operation Team',
    code: 'OPS',
    leadId: 'AWF-EMP-016',
    leadName: 'Kavita Nair',
    directorId: 'AWF-EMP-004',
    directorName: 'Shubham Jadhav',
    description: 'Accounts handling, Event & Expo logistics, vendor billing, and daily operations.',
    color: 'from-muted to-bg',
    accent: 'bg-surface-2 text-text border-border',
    kpiRate: 93,
    monthlyBudget: 210000,
  },
];
