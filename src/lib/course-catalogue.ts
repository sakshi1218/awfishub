export interface CourseProgramme {
  name: string;
  courses: string[];
}

export interface CourseProvider {
  name: string;
  programmes: CourseProgramme[];
}

export interface CourseCurriculumModule {
  title: string;
  topics: string;
}

export interface CourseCurriculum {
  modules: CourseCurriculumModule[];
}

export const courseCatalogue: CourseProvider[] = [
  {
    name: 'MindLyftAI',
    programmes: [
      {
        name: 'AI, GenAI & Agentic AI',
        courses: [
          'AI Engineering, LLM, RAG & Production AI',
          'Advanced Certification in Agentic AI and Intelligent Automation',
        ],
      },
      {
        name: 'Data Analytics',
        courses: [
          'AI-Powered Data Analytics',
          'Advanced Certification in Data Analytics with AI',
        ],
      },
      {
        name: 'Data Science, Machine Learning & Deep Learning',
        courses: [
          'Data Science with AI',
          'Python, Machine Learning & Applied Data Science',
          'Deep Learning & Neural Network Applications',
        ],
      },
      {
        name: 'Cloud Computing & DevOps',
        courses: [
          'Cloud Computing & DevOps',
          'Advanced Certification in Cloud Computing',
        ],
      },
    ],
  },
  {
    name: 'C3iHub, IIT Kanpur',
    programmes: [
      {
        name: 'Cybersecurity',
        courses: [
          'Certification Program on AI in CyberSecurity: Track A – Technical',
          'Certification Program on AI in CyberSecurity: Track B – Non-Technical',
          'AI-Powered CyberSecurity Professional Certification Program',
        ],
      },
    ],
  },
  {
    name: 'Capsule',
    programmes: [
      {
        name: 'Capsule Programmes',
        courses: [
          'Fundamentals of Data Analytics',
          'Data Analytics with AI',
          'AI Tools, Prompt Engineering & Automation for Everyone',
          'Machine Learning with AI',
        ],
      },
    ],
  },
  {
    name: 'CDAC',
    programmes: [],
  },
];

export const courseCurricula: Record<string, CourseCurriculum> = {
  'AI Engineering, LLM, RAG & Production AI': {
    modules: [
      { title: 'Python and AI foundations', topics: 'Python, data preparation, machine-learning workflow, and model evaluation.' },
      { title: 'Deep learning and language models', topics: 'Neural networks, transformers, embeddings, and large language model fundamentals.' },
      { title: 'LLM applications and RAG', topics: 'Prompt design, vector search, retrieval pipelines, and grounding responses in source data.' },
      { title: 'Production AI', topics: 'Application deployment, quality monitoring, safety checks, and an end-to-end project.' },
    ],
  },
  'Advanced Certification in Agentic AI and Intelligent Automation': {
    modules: [
      { title: 'Agent foundations', topics: 'Agent architectures, planning, reasoning loops, and task decomposition.' },
      { title: 'Tools, memory, and context', topics: 'Tool calling, structured outputs, state, memory, and retrieval.' },
      { title: 'Multi-agent workflows', topics: 'Agent coordination, workflow orchestration, human approval, and failure handling.' },
      { title: 'Evaluation and automation', topics: 'Testing, observability, safety boundaries, and a production-minded automation project.' },
    ],
  },
  'AI-Powered Data Analytics': {
    modules: [
      { title: 'Data preparation', topics: 'Data collection, cleaning, SQL queries, and reproducible analysis.' },
      { title: 'Statistics and exploration', topics: 'Descriptive statistics, exploratory analysis, and finding meaningful patterns.' },
      { title: 'Predictive analytics', topics: 'Feature preparation, introductory predictive models, and model evaluation.' },
      { title: 'AI-assisted insights', topics: 'Visual storytelling, AI-supported interpretation, and a business analytics project.' },
    ],
  },
  'Advanced Certification in Data Analytics with AI': {
    modules: [
      { title: 'Advanced analytical methods', topics: 'Statistical inference, experimentation, segmentation, and analytical design.' },
      { title: 'Data and feature engineering', topics: 'SQL workflows, data quality, feature creation, and scalable preparation.' },
      { title: 'Applied AI modeling', topics: 'Model selection, predictive analysis, validation, and explainability.' },
      { title: 'Decision intelligence', topics: 'AI-assisted BI, communicating recommendations, governance, and a capstone.' },
    ],
  },
  'Data Science with AI': {
    modules: [
      { title: 'Data science foundations', topics: 'Python, data wrangling, probability, statistics, and exploratory analysis.' },
      { title: 'Machine learning', topics: 'Supervised and unsupervised learning, feature engineering, and validation.' },
      { title: 'AI applications', topics: 'Neural networks, natural-language processing, and practical AI use cases.' },
      { title: 'End-to-end data science', topics: 'Pipelines, communicating results, responsible AI, and a portfolio project.' },
    ],
  },
  'Python, Machine Learning & Applied Data Science': {
    modules: [
      { title: 'Python programming', topics: 'Core syntax, functions, data structures, notebooks, and analysis libraries.' },
      { title: 'Applied data analysis', topics: 'Data cleaning, visualization, descriptive statistics, and exploratory analysis.' },
      { title: 'Machine-learning practice', topics: 'Regression, classification, clustering, feature preparation, and validation.' },
      { title: 'Applied project', topics: 'Build, evaluate, and present a complete data-science solution.' },
    ],
  },
  'Deep Learning & Neural Network Applications': {
    modules: [
      { title: 'Neural-network foundations', topics: 'Perceptrons, activation functions, loss, optimization, and backpropagation.' },
      { title: 'Computer vision', topics: 'Convolutional networks, image classification, transfer learning, and evaluation.' },
      { title: 'Sequence and language models', topics: 'Sequence modeling, recurrent networks, attention, and transformer concepts.' },
      { title: 'Applied deep learning', topics: 'Training workflows, deployment considerations, and a domain-focused project.' },
    ],
  },
  'Cloud Computing & DevOps': {
    modules: [
      { title: 'Cloud and Linux foundations', topics: 'Cloud concepts, command-line skills, networking, and compute and storage services.' },
      { title: 'Containers and infrastructure', topics: 'Container workflows, infrastructure as code, and environment configuration.' },
      { title: 'CI/CD and orchestration', topics: 'Build pipelines, automated testing, deployment strategies, and orchestration basics.' },
      { title: 'Operate cloud workloads', topics: 'Monitoring, access control, reliability, and a deployed application project.' },
    ],
  },
  'Advanced Certification in Cloud Computing': {
    modules: [
      { title: 'Cloud architecture', topics: 'Multi-tier design, network architecture, resilience, and service selection.' },
      { title: 'Security and governance', topics: 'Identity, data protection, policy controls, compliance, and threat modeling.' },
      { title: 'Scale and reliability', topics: 'High availability, disaster recovery, performance, and cost optimization.' },
      { title: 'Cloud automation', topics: 'Infrastructure as code, deployment patterns, observability, and a migration project.' },
    ],
  },
  'Certification Program on AI in CyberSecurity: Track A – Technical': {
    modules: [
      { title: 'Cybersecurity and AI foundations', topics: 'Security principles, threat landscapes, machine-learning basics, and data handling.' },
      { title: 'Threat data and detection', topics: 'Security telemetry, anomaly detection, classification, and threat intelligence.' },
      { title: 'AI-assisted defense', topics: 'Detection workflows, investigation support, incident triage, and response automation.' },
      { title: 'Secure and evaluate AI', topics: 'Adversarial risks, model validation, privacy, and a hands-on defensive lab.' },
    ],
  },
  'Certification Program on AI in CyberSecurity: Track B – Non-Technical': {
    modules: [
      { title: 'Cybersecurity for decision-makers', topics: 'Core security concepts, business risk, common threats, and incident impact.' },
      { title: 'AI-enabled security use cases', topics: 'How AI supports monitoring, threat intelligence, and incident response.' },
      { title: 'Governance and responsible use', topics: 'Privacy, accountability, policy, regulatory considerations, and vendor review.' },
      { title: 'Prepare and respond', topics: 'Risk prioritization, escalation, response planning, and a leadership tabletop exercise.' },
    ],
  },
  'AI-Powered CyberSecurity Professional Certification Program': {
    modules: [
      { title: 'Security operations foundations', topics: 'Threat modeling, security controls, telemetry, and incident lifecycle.' },
      { title: 'AI for threat analysis', topics: 'Threat intelligence, anomaly detection, classification, and investigation workflows.' },
      { title: 'Response and automation', topics: 'Incident triage, playbooks, human oversight, and response automation.' },
      { title: 'Secure AI practice', topics: 'Model risks, privacy, governance, evaluation, and an integrated defense project.' },
    ],
  },
  'Fundamentals of Data Analytics': {
    modules: [
      { title: 'Working with data', topics: 'Spreadsheets, data types, cleaning, and organizing reliable datasets.' },
      { title: 'Explore and summarize', topics: 'Descriptive statistics, comparisons, trends, and introductory SQL.' },
      { title: 'Visualize findings', topics: 'Chart selection, dashboard basics, and clear data storytelling.' },
      { title: 'Analytics mini-project', topics: 'Answer a practical question with a documented, evidence-based analysis.' },
    ],
  },
  'Data Analytics with AI': {
    modules: [
      { title: 'Analytics foundations', topics: 'Data cleaning, SQL, exploratory analysis, and analytical question framing.' },
      { title: 'Statistics and prediction', topics: 'Statistical reasoning, feature preparation, introductory models, and validation.' },
      { title: 'AI-assisted analysis', topics: 'Using AI tools to explore data, explain results, and accelerate reporting responsibly.' },
      { title: 'Communicate decisions', topics: 'Dashboards, recommendations, verification, and an applied analytics project.' },
    ],
  },
  'AI Tools, Prompt Engineering & Automation for Everyone': {
    modules: [
      { title: 'Understand everyday AI tools', topics: 'Generative AI concepts, common capabilities, limitations, and safe use.' },
      { title: 'Prompting for useful results', topics: 'Clear instructions, context, examples, iteration, and output verification.' },
      { title: 'Build practical workflows', topics: 'AI-assisted writing, research, planning, and repeatable no-code automations.' },
      { title: 'Responsible productivity project', topics: 'Privacy, bias awareness, human review, and a workflow for a real task.' },
    ],
  },
  'Machine Learning with AI': {
    modules: [
      { title: 'Data and ML foundations', topics: 'Python, data preparation, statistics, and supervised-learning concepts.' },
      { title: 'Core machine-learning methods', topics: 'Regression, classification, clustering, and feature engineering.' },
      { title: 'Evaluate and improve models', topics: 'Train/test design, metrics, tuning, error analysis, and responsible use.' },
      { title: 'Applied ML project', topics: 'Develop, explain, and present a complete machine-learning solution.' },
    ],
  },
};

export function slugifyCourse(course: string) {
  return course
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export const allCourses = courseCatalogue.flatMap((provider) =>
  provider.programmes.flatMap((programme) =>
    programme.courses.map((course, index) => ({
      course,
      provider: provider.name,
      programme: programme.name,
      slug: slugifyCourse(course),
      fee: provider.name === 'C3iHub, IIT Kanpur' ? 65000 + index * 5000 : provider.name === 'Capsule' ? 18000 + index * 2000 : 45000 + index * 5000,
    }))
  )
);
