import { DEPARTMENTS } from '../constants/board';

export const getProjectDepts = (proj) => {
  if (!proj) return [DEPARTMENTS[0]];
  const matchSingle = (raw) => {
    const s = String(raw).trim();
    if (!s) return null;
    if (DEPARTMENTS.includes(s)) return s;
    const found = DEPARTMENTS.find(dept => {
      const base = dept.split('（')[0].replace(/^大/, '');
      const cleanS = s.replace(/^大/, '');
      return cleanS.includes(base) || dept.includes(s);
    });
    return found || null;
  };

  if (Array.isArray(proj.departments) && proj.departments.length > 0) {
    const valid = proj.departments.map(matchSingle).filter(Boolean);
    if (valid.length > 0) return Array.from(new Set(valid));
  }
  if (Array.isArray(proj.department) && proj.department.length > 0) {
    const valid = proj.department.map(matchSingle).filter(Boolean);
    if (valid.length > 0) return Array.from(new Set(valid));
  }
  if (typeof proj.department === 'string' && proj.department.trim() !== '') {
    const parts = proj.department.split(/[/,，、;；|+\s]+/).filter(Boolean);
    const matched = parts.map(matchSingle).filter(Boolean);
    if (matched.length > 0) return Array.from(new Set(matched));
    const wholeMatch = matchSingle(proj.department);
    if (wholeMatch) return [wholeMatch];
  }
  return [DEPARTMENTS[0]];
};

export const formatToYMD = (raw) => {
  if (!raw) return '';
  const s = String(raw).trim();
  if (!s) return '';
  if (/^\d{4}年\d{1,2}月\d{1,2}日$/.test(s)) return s;
  const m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) {
    return `${m[1]}年${parseInt(m[2], 10)}月${parseInt(m[3], 10)}日`;
  }
  return s;
};

export const toDateInputValue = (raw) => {
  if (!raw) return '';
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{4})[年\-/.](\d{1,2})[月\-/.](\d{1,2})/);
  if (m) {
    return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
  }
  return '';
};

export const sanitizeAmountInput = (val) => {
  if (val === undefined || val === null) return '';
  let cleaned = String(val).replace(/[^\d.]/g, '');
  const parts = cleaned.split('.');
  if (parts.length > 2) {
    cleaned = parts[0] + '.' + parts.slice(1).join('');
  }
  if (parts.length === 2 && parts[1].length > 2) {
    cleaned = parts[0] + '.' + parts[1].slice(0, 2);
  }
  return cleaned;
};

export const formatAmountTwoDecimals = (val) => {
  const cleaned = sanitizeAmountInput(val);
  if (!cleaned) return '';
  const num = parseFloat(cleaned);
  return isNaN(num) ? '' : num.toFixed(2);
};
