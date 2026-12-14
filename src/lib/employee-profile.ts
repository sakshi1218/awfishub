function datePart(value: string | Date): string | null {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date);
}

export function formatEmployeeTenure(joiningDate: string | Date | null | undefined, asOf = new Date()): string {
  if (!joiningDate) return 'Not provided';
  const joinedKey = typeof joiningDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(joiningDate)
    ? joiningDate.slice(0, 10)
    : datePart(joiningDate);
  const todayKey = datePart(asOf);
  if (!joinedKey || !todayKey) return 'Unavailable';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(joinedKey)) return 'Unavailable';
  const parsedJoiningDate = new Date(`${joinedKey}T00:00:00Z`);
  if (!Number.isFinite(parsedJoiningDate.getTime()) || parsedJoiningDate.toISOString().slice(0, 10) !== joinedKey) return 'Unavailable';
  if (joinedKey > todayKey) return 'Joining date is in the future';

  const [joinedYear, joinedMonth, joinedDay] = joinedKey.split('-').map(Number);
  const [todayYear, todayMonth, todayDay] = todayKey.split('-').map(Number);
  let months = (todayYear - joinedYear) * 12 + todayMonth - joinedMonth;
  const monthEnd = new Date(Date.UTC(todayYear, todayMonth, 0)).getUTCDate();
  if (todayDay < Math.min(joinedDay, monthEnd)) months -= 1;
  if (months >= 1) {
    const years = Math.floor(months / 12);
    const remainingMonths = months % 12;
    if (years && remainingMonths) return `${years} ${years === 1 ? 'year' : 'years'}, ${remainingMonths} ${remainingMonths === 1 ? 'month' : 'months'}`;
    if (years) return `${years} ${years === 1 ? 'year' : 'years'}`;
    return `${remainingMonths} ${remainingMonths === 1 ? 'month' : 'months'}`;
  }
  const days = Math.floor((Date.parse(`${todayKey}T00:00:00Z`) - Date.parse(`${joinedKey}T00:00:00Z`)) / 86_400_000);
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}
