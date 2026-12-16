import { normalizeInquiryEmail, normalizeInquiryMobile } from './counselor-inquiry-domain';

export function counselorAnalyticsInquiryReference(day: string, key: string, suffix: string): string {
  if (!/^\d{8}$/.test(day) || !/^[A-F0-9]{8}$/.test(key) || !/^[A-F0-9]{4}$/.test(suffix)) {
    throw new Error('Counselor analytics inquiry reference fixture is invalid.');
  }
  return `INQ-${day}-${key}${suffix}`;
}

export function counselorAnalyticsInquiryContact(name: string, key: string, numericKey: string, phoneSuffix: string) {
  if (!name.trim() || !/^[A-F0-9]+$/i.test(key) || !/^\d{4,}$/.test(numericKey) || !/^\d$/.test(phoneSuffix)) {
    throw new Error('Counselor analytics inquiry contact fixture is invalid.');
  }
  const mobileNumber = `+91 98${numericKey.slice(0, 4)}${phoneSuffix}`;
  const email = `${name.toLowerCase().replaceAll(' ', '.')}.${key}@example.invalid`;
  return {
    mobileNumber,
    mobileNormalized: normalizeInquiryMobile(mobileNumber),
    email,
    emailNormalized: normalizeInquiryEmail(email),
  };
}

export function counselorAnalyticsCompletedSessionInterval(now = new Date()) {
  const endsAt = new Date(now.getTime() - 60 * 60 * 1000);
  const startsAt = new Date(endsAt.getTime() - 30 * 60 * 1000);
  return { startsAt, endsAt };
}

export function counselorAnalyticsReportDateRange(now = new Date()) {
  return {
    from: new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10),
    to: new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10),
  };
}
