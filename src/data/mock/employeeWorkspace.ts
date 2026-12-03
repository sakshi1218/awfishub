export const MOCK_EMPLOYEE_COURSE_PROGRESS = [
  {
    courseId: 'CRS-MINDLYFTAI',
    progressPct: 68,
    nextLesson: 'Accessible assessment interfaces',
  },
  {
    courseId: 'CRS-CAPSULE',
    progressPct: 42,
    nextLesson: 'Building reliable API integrations',
  },
] as const;

export type EmployeeWorkspaceMeeting = {
  id: string;
  title: string;
  type: string;
  time: string;
  startsAt: string;
  organizer: string;
  location: string;
  attendeeIds: string[];
};

export const MOCK_EMPLOYEE_MEETINGS: EmployeeWorkspaceMeeting[] = [
  {
    id: 'MTG-EMP-01',
    title: 'Platform Engineering Weekly Stand-up',
    type: 'Team meeting',
    time: '2026-12-03 10:00 AM',
    startsAt: '2026-12-03T10:00:00',
    organizer: 'Tanvi Patil',
    location: 'Engineering Room / Google Meet',
    attendeeIds: ['AWF-EMP-013'],
  },
  {
    id: 'MTG-EMP-02',
    title: 'Assessment Runner Sprint Review',
    type: 'Sprint review',
    time: '2026-12-04 03:00 PM',
    startsAt: '2026-12-04T15:00:00',
    organizer: 'Shubham Jadhav',
    location: 'Google Meet',
    attendeeIds: ['AWF-EMP-013'],
  },
];

export const MOCK_EMPLOYEE_ANNOUNCEMENTS = [
  {
    id: 'ANN-EMP-01',
    title: 'December all-hands meeting',
    description: 'Join the company update and year-end planning session on December 8.',
    publishedDate: '2026-12-01',
    publisher: 'People Operations',
    category: 'Company',
    priority: 'High',
  },
  {
    id: 'ANN-EMP-02',
    title: 'Learning hours are open',
    description: 'Use the learning hub to continue your enrolled courses and share progress with your manager.',
    publishedDate: '2026-11-28',
    publisher: 'Learning & Development',
    category: 'Department',
    priority: 'Normal',
  },
] as const;
