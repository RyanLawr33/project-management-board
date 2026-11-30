export const STORAGE_KEY = 'nexusboard_projects_v1';
export const TODOS_STORAGE_KEY = 'nexusboard_todos_v1';

export const STAGES = {
  COMPLETED: '已落地',
  PENDING_INSTALL: '已确认方案-待落地',
  IN_PROGRESS: '推进中-高概率',
  EARLY_LEAD: '早期线索',
  LOST: '已流失'
};

export const PROJECT_TYPES = [
  '内球幕', '外球幕', '沉浸式空间', '穹顶屏', '圆盘屏', '弧形/长条屏', '其他定制'
];

export const FILTER_TYPE_OPTIONS = [...PROJECT_TYPES, '未选定类型'];

export const DEPARTMENTS = [
  '华东业务部', '华南业务部', '华北业务部',
  '西南业务部', '华中业务部',
  '行业一部', '行业二部', '行业三部', '渠道合作部', '海外业务部'
];

export const THEME_COLORS = {
  blue: '#4A77A8',
  dark: '#0f172a',
  gray: '#64748b',
  lightGray: '#f8fafc',
  white: '#ffffff',
  chartCompleted: '#4E9A84',   // 静谧松石绿（已落地）
  chartPending: '#8E7CC3',     // 雾霭丁香紫（待落地）
  chartInProgress: '#4A77A8',  // 商务钢蓝（推进中）
  chartLead: '#D9B36C',        // 香槟琥珀金（早期线索）
  chartLost: '#C86D6D'         // 陶土玫瑰红（已流失）
};

export const STAGE_COLOR_MAP = {
  [STAGES.COMPLETED]: THEME_COLORS.chartCompleted,
  [STAGES.PENDING_INSTALL]: THEME_COLORS.chartPending,
  [STAGES.IN_PROGRESS]: THEME_COLORS.chartInProgress,
  [STAGES.EARLY_LEAD]: THEME_COLORS.chartLead,
  [STAGES.LOST]: THEME_COLORS.chartLost,
};

export const TYPE_COLORS = [
  '#4E9A84', '#3D7D6A', '#6BB09B', '#2F6656', '#8BC4B2', '#5A8F8A', '#7DA68C'
];

export const BLUE_TYPE_COLORS = [
  '#4A77A8', '#3B628C', '#6790BC', '#2E4F73', '#528099', '#82A7CC', '#395A7A', '#A1BFD9'
];

// 完全虚构的开源演示数据（不含任何真实客户、项目线索或图片）
export const MOCK_PROJECTS = [
  {
    id: 1,
    name: '示范项目A - 智慧科普馆球幕影院',
    stage: STAGES.COMPLETED,
    projectType: '内球幕',
    department: DEPARTMENTS[0],
    departments: [DEPARTMENTS[0]],
    date: '2026年5月18日',
    leadDate: '2026-01-12',
    completedDate: '2026-05-18',
    factory: '合作厂商 A',
    stakeholders: '张明, 李华',
    scale: '16米直径球幕',
    location: '杭州',
    sysScale: '主控系统 Pro * 2台',
    etStatus: '已完成联调',
    purchaseAmount: '680000.00',
    background: '某科普场馆新建 16M 球幕影院，用于沉浸式科普影片展映与互动教学（演示数据）。',
    progress: '已完成整机终验并稳定运行',
    needs: '无',
    isSuspended: false,
    imageUrl: '',
    progressHistory: [
      { id: 1779062400000, date: '2026-05-18', text: '现场点亮与色彩校正验收通过，项目正式交付（演示进展）。', image: '', isHighlight: true }
    ]
  },
  {
    id: 2,
    name: '示范项目B - 城市规划馆沉浸空间',
    stage: STAGES.COMPLETED,
    projectType: '沉浸式空间',
    department: DEPARTMENTS[1],
    departments: [DEPARTMENTS[1]],
    date: '2026年4月10日',
    leadDate: '2025-11-20',
    completedDate: '2026-04-10',
    factory: '合作厂商 B',
    stakeholders: '王强',
    scale: '约 240㎡ 五面沉浸空间',
    location: '深圳',
    sysScale: '主控系统 Ultra * 1台 + 播控节点 * 4',
    etStatus: '正常运行',
    purchaseAmount: '1120000.00',
    background: '城市规划馆数字沙盘与五面环绕沉浸展厅改造项目（演示数据）。',
    progress: '已交付验收',
    needs: '常规远程巡检',
    isSuspended: false,
    imageUrl: '',
    progressHistory: []
  },
  {
    id: 3,
    name: '示范项目C - 商业中心异形穹顶屏',
    stage: STAGES.IN_PROGRESS,
    projectType: '穹顶屏',
    department: `${DEPARTMENTS[2]}、${DEPARTMENTS[9]}`,
    departments: [DEPARTMENTS[2], DEPARTMENTS[9]],
    date: '2026年8月20日',
    leadDate: '2026-06-05',
    completedDate: '',
    factory: '合作厂商 C',
    stakeholders: '陈晨, Alex',
    scale: '约 300㎡ 曲面穹顶',
    location: '新加坡',
    sysScale: '主控系统 Pro * 2台',
    etStatus: '样机测试中',
    purchaseAmount: '860000.00',
    background: '多部门协同跟进的海外商业综合体中庭曲面穹顶大屏项目（演示数据）。',
    progress: '已完成曲面映射样机测试，进入商务定型阶段',
    needs: '技术方案评审支持',
    isSuspended: false,
    imageUrl: '',
    progressHistory: [
      { id: 1787184000000, date: '2026-08-20', text: '多部门协同完成异形抽点测试，客户技术团队确认方案可行（演示进展）。', image: '', isHighlight: true }
    ]
  },
  {
    id: 4,
    name: '示范项目D - 科技展厅外球幕地标',
    stage: STAGES.PENDING_INSTALL,
    projectType: '外球幕',
    department: DEPARTMENTS[3],
    departments: [DEPARTMENTS[3]],
    date: '2026年7月15日',
    leadDate: '2026-04-02',
    completedDate: '',
    factory: '合作厂商 A',
    stakeholders: '赵伟',
    scale: '10米直径户外球幕',
    location: '成都',
    sysScale: '主控系统 Pro * 1台 + 光电传输套件',
    etStatus: '待发货',
    purchaseAmount: '540000.00',
    background: '科技园区入口广场标志性户外球幕装置（演示数据）。',
    progress: '方案已锁定，等待土建供电完工后进场',
    needs: '确认现场配电标准',
    isSuspended: false,
    imageUrl: '',
    progressHistory: [
      { id: 1784073600000, date: '2026-07-15', text: '硬件配置清单已确认锁单，排期下月进场安装（演示进展）。', image: '', isHighlight: true }
    ]
  },
  {
    id: 5,
    name: '示范项目E - 交通枢纽弧形长条屏',
    stage: STAGES.EARLY_LEAD,
    projectType: '弧形/长条屏',
    department: DEPARTMENTS[5],
    departments: [DEPARTMENTS[5]],
    date: '2026年9月1日',
    leadDate: '2026-09-01',
    completedDate: '',
    factory: '合作厂商 D',
    stakeholders: '周敏',
    scale: '长 60 米曲面飘带屏',
    location: '上海',
    sysScale: '待评估',
    etStatus: '待确认',
    purchaseAmount: '',
    background: '大型交通枢纽航站楼中庭吊装弧形长条创意屏（演示数据）。',
    progress: '初步需求沟通中',
    needs: '出具概念带载方案',
    isSuspended: false,
    imageUrl: '',
    progressHistory: []
  },
  {
    id: 6,
    name: '示范项目F - 主题公园圆盘屏（已搁置）',
    stage: STAGES.LOST,
    projectType: '圆盘屏',
    department: DEPARTMENTS[8],
    departments: [DEPARTMENTS[8]],
    date: '2026年3月15日',
    leadDate: '2026-01-25',
    completedDate: '',
    factory: '合作厂商 B',
    stakeholders: '孙磊',
    scale: '12米直径圆盘屏',
    location: '武汉',
    sysScale: '暂未确认',
    etStatus: '无',
    purchaseAmount: '',
    background: '主题乐园夜游演艺舞台圆盘屏幕，因预算调整暂缓（演示数据）。',
    progress: '项目资金暂停，归档观察',
    needs: '归档',
    isSuspended: true,
    imageUrl: '',
    progressHistory: []
  }
];
