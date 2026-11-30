import { STAGES, PROJECT_TYPES } from '../constants/board';
import { getProjectDepts, toDateInputValue, formatAmountTwoDecimals } from './format';

export const CSV_HEADERS = [
  '项目名称', '项目阶段', '屏幕类型', '所属部门', '合作供应商',
  '项目地点', '线索获取时间', '落地时间', '系统采购额', '干系人',
  '项目规模', '项目系统规模', '媒体服务器状态', '项目背景简介',
  '当前进度描述', '所需协助', '是否挂起'
];

export const CSV_KEYS = [
  'name', 'stage', 'projectType', 'department', 'factory',
  'location', 'leadDate', 'completedDate', 'purchaseAmount', 'stakeholders',
  'scale', 'sysScale', 'etStatus', 'background',
  'progress', 'needs', 'isSuspended'
];

export const escapeCsvCell = (val) => {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

export const buildCsvTemplateContent = () => {
  const sampleRow1 = [
    '示例项目A-智慧展厅球幕', '已落地', '内球幕', '华东业务部', '合作厂商 A', '杭州',
    '2026-01-15', '2026-05-20', '680000.00', '张明/李华', '16米直径', '主控系统 Pro * 2台',
    '正常', '建设 16M 直径球幕用于沉浸式展陈演示', '已验收交付', '无', '否'
  ].join(',');

  const sampleRow2 = [
    '示例项目B-商业中心弧形屏', '推进中-高概率', '弧形/长条屏', '华南业务部、海外业务部', '合作厂商 B', '新加坡',
    '2026-06-01', '', '450000.00', '王强', '约 300㎡ 曲面异形', '主控系统 Ultra * 1台',
    '测试中', '多部门协同推进的商业中心异形长条屏项目', '样机测试与方案深化中', '提供技术指导', '否'
  ].join(',');

  return '\uFEFF' + CSV_HEADERS.join(',') + '\n' + sampleRow1 + '\n' + sampleRow2;
};

export const buildProjectsExportCsv = (targetList) => {
  const rows = targetList.map((p) => {
    const depts = getProjectDepts(p).join('、');
    const values = [
      p.name || '',
      p.stage || '',
      p.projectType || '',
      depts,
      p.factory || '',
      p.location || '',
      toDateInputValue(p.leadDate) || p.leadDate || '',
      toDateInputValue(p.completedDate) || p.completedDate || '',
      formatAmountTwoDecimals(p.purchaseAmount) || '',
      p.stakeholders || '',
      p.scale || '',
      p.sysScale || '',
      p.etStatus || '',
      p.background || '',
      p.progress || '',
      p.needs || '',
      p.isSuspended ? '是' : '否'
    ];
    return values.map(escapeCsvCell).join(',');
  });

  return '\uFEFF' + CSV_HEADERS.join(',') + '\r\n' + rows.join('\r\n');
};

export const parseCSVText = (text) => {
  const rows = [];
  let currentRow = [];
  let currentCell = '';
  let inQuotes = false;
  const cleanText = text.replace(/^\uFEFF/, '');

  for (let i = 0; i < cleanText.length; i++) {
    const char = cleanText[i];
    const nextChar = cleanText[i + 1];

    if (inQuotes) {
      if (char === '"' && nextChar === '"') {
        currentCell += '"';
        i++;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        currentCell += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === ',') {
        currentRow.push(currentCell.trim());
        currentCell = '';
      } else if (char === '\r' && nextChar === '\n') {
        currentRow.push(currentCell.trim());
        rows.push(currentRow);
        currentRow = [];
        currentCell = '';
        i++;
      } else if (char === '\n' || char === '\r') {
        currentRow.push(currentCell.trim());
        rows.push(currentRow);
        currentRow = [];
        currentCell = '';
      } else {
        currentCell += char;
      }
    }
  }

  if (currentCell !== '' || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    rows.push(currentRow);
  }

  return rows.filter(row => row.some(cell => cell !== ''));
};

export const normalizeStage = (rawStage) => {
  if (!rawStage) return STAGES.EARLY_LEAD;
  const s = String(rawStage).trim();
  if (Object.values(STAGES).includes(s)) return s;
  if (s.includes('待落地') || s.includes('已确认')) return STAGES.PENDING_INSTALL;
  if (s.includes('已落地') || s.includes('完成') || s.includes('已交付')) return STAGES.COMPLETED;
  if (s.includes('推进') || s.includes('概率')) return STAGES.IN_PROGRESS;
  if (s.includes('流失') || s.includes('暂停') || s.includes('取消')) return STAGES.LOST;
  return STAGES.EARLY_LEAD;
};

export const normalizeDepartments = (rawDept) => getProjectDepts({ department: rawDept });

export const normalizeProjectType = (rawType) => {
  if (!rawType) return '';
  const s = String(rawType).trim();
  if (!s || s === '未选定类型' || s === '无' || s === '暂无') return '';
  if (PROJECT_TYPES.includes(s)) return s;
  if (s.includes('内球')) return '内球幕';
  if (s.includes('外球')) return '外球幕';
  if (s.includes('沉浸')) return '沉浸式空间';
  if (s.includes('穹顶')) return '穹顶屏';
  if (s.includes('圆盘')) return '圆盘屏';
  if (s.includes('弧形') || s.includes('长条') || s.includes('飘带')) return '弧形/长条屏';
  if (s.includes('定制') || s.includes('异形') || s.includes('其他')) return '其他定制';
  return '';
};

export const mapHeaderToKey = (headerText) => {
  const h = String(headerText).replace(/\s+/g, '');
  const exactIdx = CSV_HEADERS.indexOf(h);
  if (exactIdx !== -1) return CSV_KEYS[exactIdx];

  if (h.includes('项目名称') || h === '名称' || h === '项目') return 'name';
  if (h.includes('阶段') || (h.includes('状态') && !h.includes('服务器') && !h.includes('挂起'))) return 'stage';
  if (h.includes('类型')) return 'projectType';
  if (h.includes('部门') || h.includes('归属')) return 'department';
  if (h.includes('供应商') || h.includes('厂商') || h.includes('合作方')) return 'factory';
  if (h.includes('地点') || h.includes('城市') || h.includes('地区')) return 'location';
  if ((h.includes('线索') && h.includes('时间')) || h.includes('起始时间')) return 'leadDate';
  if (h.includes('采购额') || h.includes('金额') || h.includes('合同额')) return 'purchaseAmount';
  if (h.includes('落地时间') || h.includes('交付时间')) return 'completedDate';
  if (h.includes('干系人') || h.includes('负责人')) return 'stakeholders';
  if (h.includes('系统规模') || h.includes('设备规模')) return 'sysScale';
  if (h.includes('规模') || h.includes('面积') || h.includes('直径')) return 'scale';
  if (h.includes('媒体服务器')) return 'etStatus';
  if (h.includes('背景') || h.includes('简介')) return 'background';
  if (h.includes('进度') || h.includes('进展')) return 'progress';
  if (h.includes('协助') || h.includes('支持')) return 'needs';
  if (h.includes('挂起') || h.includes('搁置')) return 'isSuspended';
  return null;
};

export const decodeCsvBuffer = (buffer) => {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('gbk').decode(buffer);
  }
};
