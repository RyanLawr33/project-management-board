import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  PieChart, Pie, Cell, ResponsiveContainer, Tooltip as RechartsTooltip,
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Legend, LabelList
} from 'recharts';
import {
  LayoutDashboard, List, Activity, User, MapPin, Calendar,
  Monitor, ChevronLeft, Building, Target, Zap, Download, Upload, Trash2, ChevronDown, Check, Plus, Edit2, PauseCircle, PlayCircle, Compass, Filter, RotateCcw, ArrowUpDown, Search, X, Eraser
} from 'lucide-react';
import {
  STORAGE_KEY, TODOS_STORAGE_KEY, STAGES, PROJECT_TYPES, FILTER_TYPE_OPTIONS,
  DEPARTMENTS, THEME_COLORS, STAGE_COLOR_MAP, TYPE_COLORS, BLUE_TYPE_COLORS, MOCK_PROJECTS
} from './constants/board';
import {
  getProjectDepts, formatToYMD, toDateInputValue, sanitizeAmountInput, formatAmountTwoDecimals
} from './utils/format';
import {
  CSV_KEYS, buildCsvTemplateContent, buildProjectsExportCsv, parseCSVText,
  normalizeStage, normalizeDepartments, normalizeProjectType, mapHeaderToKey, decodeCsvBuffer
} from './utils/csv';
import {
  fetchProjectsApi, saveProjectsApi, fetchTodosApi, saveTodosApi, uploadImageApi,
  isCloudMode, checkAuthSessionApi, loginWithPasscodeApi
} from './api/client';

export default function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(() => {
    if (isCloudMode()) return false;
    return window.localStorage.getItem('nexus_auth_token') === 'verified';
  });
  const [pwdInput, setPwdInput] = useState('');
  const [pwdError, setPwdError] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  useEffect(() => {
    if (!isCloudMode()) return;
    checkAuthSessionApi().then((authed) => {
      if (authed) {
        setIsAuthenticated(true);
      }
    });
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    if (isLoggingIn) return;
    setIsLoggingIn(true);
    try {
      const res = await loginWithPasscodeApi(pwdInput);
      if (res.ok) {
        setIsAuthenticated(true);
        setPwdError(false);
      } else {
        setPwdError(true);
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const [projects, setProjectsState] = useState(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.error("Failed to read saved projects:", e);
    }
    return MOCK_PROJECTS;
  });
  const [currentView, setCurrentView] = useState('dashboard');
  const [displayView, setDisplayView] = useState('dashboard');
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [selectedStage, setSelectedStage] = useState(null);
  const [selectedProject, setSelectedProject] = useState(null);
  const [logoImgError, setLogoImgError] = useState(true);
  const [isDetailDeptOpen, setIsDetailDeptOpen] = useState(false);
  const [isFormDeptOpen, setIsFormDeptOpen] = useState(false);
  const [deptChartView, setDeptChartView] = useState('count');
  const [isDeptChartMenuOpen, setIsDeptChartMenuOpen] = useState(false);
  
  const [isAmountFilterOpen, setIsAmountFilterOpen] = useState(false);
  const [amountStartDate, setAmountStartDate] = useState('');
  const [amountEndDate, setAmountEndDate] = useState('');

  const [modalDepartment, setModalDepartment] = useState(null);
  const [modalStartDate, setModalStartDate] = useState('');
  const [modalEndDate, setModalEndDate] = useState('');
  const [isModalTimeFilterOpen, setIsModalTimeFilterOpen] = useState(false);

  const ALL_STAGES = useMemo(() => Object.values(STAGES), []);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [filterDepts, setFilterDepts] = useState(DEPARTMENTS);
  const [filterStages, setFilterStages] = useState(() => Object.values(STAGES));
  const [filterTypes, setFilterTypes] = useState(FILTER_TYPE_OPTIONS);
  const [filterStartDate, setFilterStartDate] = useState('');
  const [filterEndDate, setFilterEndDate] = useState('');
  const [searchKeyword, setSearchKeyword] = useState('');
  const [isSortByStage, setIsSortByStage] = useState(false);

  const projectsRef = useRef(projects);
  const projectsVersionRef = useRef('');
  const projectsSaveStateRef = useRef({ inFlight: false, queued: null });
  const todosVersionRef = useRef('');
  const todosSaveStateRef = useRef({ inFlight: false, queued: null });
  const [syncConflict, setSyncConflict] = useState(null);

  const uploadImageToServer = (dataUrl) => uploadImageApi(dataUrl);

  const fetchProjectsFromServer = async () => {
    const res = await fetchProjectsApi();
    if (!res.ok) return;
    if (res.version) projectsVersionRef.current = res.version;
    const data = res.data;
    if (Array.isArray(data) && data.length > 0) {
      projectsRef.current = data;
      setProjectsState(data);
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      } catch (e) {}
    } else if (Array.isArray(data) && data.length === 0) {
      const localSaved = window.localStorage.getItem(STORAGE_KEY);
      const initialData = localSaved ? JSON.parse(localSaved) : MOCK_PROJECTS;
      const saved = await saveProjectsApi(initialData);
      if (saved.version) projectsVersionRef.current = saved.version;
    }
  };

  useEffect(() => {
    if (isCloudMode() && !isAuthenticated) return;
    fetchProjectsFromServer();
  }, [isAuthenticated]);

  const persistProjectsToServer = async (next, force = false) => {
    const state = projectsSaveStateRef.current;
    if (state.inFlight && !force) {
      state.queued = next;
      return;
    }
    state.inFlight = true;
    try {
      const res = await saveProjectsApi(next, { expectedVersion: projectsVersionRef.current, force });
      if (res.conflict) {
        state.queued = null;
        setSyncConflict({ type: 'projects', pendingData: next });
        return;
      }
      if (res.ok && res.version) {
        projectsVersionRef.current = res.version;
      }
    } finally {
      state.inFlight = false;
      if (state.queued) {
        const queuedNext = state.queued;
        state.queued = null;
        persistProjectsToServer(queuedNext, false);
      }
    }
  };

  const setProjects = (updater) => {
    const prev = projectsRef.current;
    const next = typeof updater === 'function' ? updater(prev) : updater;
    projectsRef.current = next;
    setProjectsState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch (e) {
      console.error("Local save error:", e);
    }
    persistProjectsToServer(next, false);
  };
  
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);

  const [isUpdateModalOpen, setIsUpdateModalOpen] = useState(false);
  const [updateTargetProject, setUpdateTargetProject] = useState(null);
  const [updateFormData, setUpdateFormData] = useState({ text: '', date: '', image: '', isHighlight: false });

  const [editingProgressKey, setEditingProgressKey] = useState(null);
  const [editingProgressText, setEditingProgressText] = useState('');
  const [isClearingHighlights, setIsClearingHighlights] = useState(false);

  const [completedDatePrompt, setCompletedDatePrompt] = useState({
    isOpen: false,
    projectId: null,
    dateValue: ''
  });

  const [todos, setTodosState] = useState(() => {
    try {
      const saved = window.localStorage.getItem(TODOS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.error("Failed to read saved todos:", e);
    }
    return [];
  });
  const [isTodoModalOpen, setIsTodoModalOpen] = useState(false);
  const [isTodoProjDropdownOpen, setIsTodoProjDropdownOpen] = useState(false);
  const [todoFormData, setTodoFormData] = useState({
    projectIds: [],
    text: '',
    assignee: '',
    dueDate: ''
  });

  const todosRef = useRef(todos);

  const fetchTodosFromServer = async () => {
    const res = await fetchTodosApi();
    if (!res.ok) return;
    if (res.version) todosVersionRef.current = res.version;
    const data = res.data;
    if (Array.isArray(data) && data.length > 0) {
      todosRef.current = data;
      setTodosState(data);
      try {
        window.localStorage.setItem(TODOS_STORAGE_KEY, JSON.stringify(data));
      } catch (e) {}
    } else if (Array.isArray(data) && data.length === 0) {
      const localSaved = window.localStorage.getItem(TODOS_STORAGE_KEY);
      const initialTodos = localSaved ? JSON.parse(localSaved) : [];
      if (initialTodos.length > 0) {
        const saved = await saveTodosApi(initialTodos);
        if (saved.version) todosVersionRef.current = saved.version;
      }
    }
  };

  useEffect(() => {
    if (isCloudMode() && !isAuthenticated) return;
    fetchTodosFromServer();
  }, [isAuthenticated]);

  const persistTodosToServer = async (next, force = false) => {
    const state = todosSaveStateRef.current;
    if (state.inFlight && !force) {
      state.queued = next;
      return;
    }
    state.inFlight = true;
    try {
      const res = await saveTodosApi(next, { expectedVersion: todosVersionRef.current, force });
      if (res.conflict) {
        state.queued = null;
        setSyncConflict({ type: 'todos', pendingData: next });
        return;
      }
      if (res.ok && res.version) {
        todosVersionRef.current = res.version;
      }
    } finally {
      state.inFlight = false;
      if (state.queued) {
        const queuedNext = state.queued;
        state.queued = null;
        persistTodosToServer(queuedNext, false);
      }
    }
  };

  const setTodos = (updater) => {
    const prev = todosRef.current;
    const next = typeof updater === 'function' ? updater(prev) : updater;
    todosRef.current = next;
    setTodosState(next);
    try {
      window.localStorage.setItem(TODOS_STORAGE_KEY, JSON.stringify(next));
    } catch (e) {
      console.error("Local save todos error:", e);
    }
    persistTodosToServer(next, false);
  };

  const openTodoModal = () => {
    setTodoFormData({
      projectIds: projects.length > 0 ? [projects[0].id] : [],
      text: '',
      assignee: '',
      dueDate: new Date().toISOString().split('T')[0]
    });
    setIsTodoProjDropdownOpen(false);
    setIsTodoModalOpen(true);
  };

  const closeTodoModal = () => {
    setIsTodoModalOpen(false);
    setIsTodoProjDropdownOpen(false);
  };

  const toggleTodoProjectSelect = (projId) => {
    setTodoFormData(prev => {
      const exists = prev.projectIds.includes(projId);
      if (exists) {
        return { ...prev, projectIds: prev.projectIds.filter(id => id !== projId) };
      } else {
        return { ...prev, projectIds: [...prev.projectIds, projId] };
      }
    });
  };

  const submitTodo = (e) => {
    e.preventDefault();
    if (!todoFormData.text.trim()) return;

    const selectedProjs = projects
      .filter(p => todoFormData.projectIds.includes(p.id))
      .map(p => ({ id: p.id, name: p.name, stage: p.stage }));

    const newTodo = {
      id: Date.now(),
      projectIds: todoFormData.projectIds,
      projectSnapshots: selectedProjs,
      text: todoFormData.text.trim(),
      assignee: todoFormData.assignee.trim(),
      dueDate: todoFormData.dueDate,
      completed: false,
      createdAt: new Date().toISOString()
    };

    setTodos(prev => [newTodo, ...prev]);
    closeTodoModal();
  };

  const toggleTodoComplete = (todoId) => {
    setTodos(prev => prev.map(t => 
      t.id === todoId ? { ...t, completed: !t.completed } : t
    ));
  };

  const deleteTodoItem = (todoId, e) => {
    e.stopPropagation();
    setTodos(prev => prev.filter(t => t.id !== todoId));
  };

  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importMode, setImportMode] = useState('upsert');
  const [importFeedback, setImportFeedback] = useState('');

  const showImportFeedback = (msg) => {
    setImportFeedback(msg);
    setTimeout(() => {
      setImportFeedback((prev) => (prev === msg ? '' : prev));
    }, 4500);
  };

  const exportProjectsToCSV = (listToExport) => {
    const targetList = Array.isArray(listToExport) ? listToExport : projects;
    const csvContent = buildProjectsExportCsv(targetList);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    const today = new Date().toISOString().split('T')[0];
    link.setAttribute('href', url);
    link.setAttribute('download', `NexusBoard_项目列表_${today}_${targetList.length}条.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showImportFeedback(`已导出 ${targetList.length} 条项目数据（17列标准 CSV）`);
  };

  const downloadTemplate = () => {
    const csvContent = buildCsvTemplateContent();
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', 'NexusBoard_项目导入模板.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = decodeCsvBuffer(event.target.result);

      const rows = parseCSVText(text);
      if (rows.length < 2) {
        e.target.value = '';
        return;
      }

      const headerRow = rows[0];
      const columnMapping = headerRow.map((headerText, idx) => {
        const mappedKey = mapHeaderToKey(headerText);
        return mappedKey || CSV_KEYS[idx] || null;
      });

      const parsedItems = [];
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        if (row.every(cell => !cell || cell.trim() === '')) continue;

        const rawMap = {};
        CSV_KEYS.forEach(k => { rawMap[k] = ''; });

        row.forEach((cellValue, colIdx) => {
          const key = columnMapping[colIdx];
          if (key) {
            rawMap[key] = cellValue || '';
          }
        });

        if (!rawMap.name || rawMap.name.trim() === '') continue;

        const proj = {
          id: Date.now() + i,
          progressHistory: [],
          ...rawMap,
          name: rawMap.name.trim(),
        };

        proj.stage = normalizeStage(rawMap.stage);
        proj.projectType = normalizeProjectType(rawMap.projectType);
        proj.leadDate = toDateInputValue(rawMap.leadDate);
        proj.completedDate = toDateInputValue(rawMap.completedDate);
        if (proj.stage === STAGES.COMPLETED && !proj.completedDate) {
          proj.completedDate = proj.leadDate || new Date().toISOString().split('T')[0];
        }
        proj.date = formatToYMD(proj.completedDate || proj.leadDate || '');
        proj.purchaseAmount = formatAmountTwoDecimals(rawMap.purchaseAmount);
        const depts = normalizeDepartments(rawMap.department);
        proj.departments = depts;
        proj.department = depts.join('、');

        const rawSuspend = String(rawMap.isSuspended || '').trim().toLowerCase();
        proj.isSuspended = rawSuspend === '是' || rawSuspend === 'true' || rawSuspend === '1' || rawSuspend.includes('挂起');

        if (proj.progress && proj.progress.trim() !== '') {
          proj.progressHistory = [
            {
              id: Date.now() + i * 100,
              text: proj.progress.trim(),
              date: proj.leadDate || new Date().toISOString().split('T')[0],
              image: '',
              isHighlight: false
            }
          ];
        }

        parsedItems.push({ proj, rawMap });
      }

      if (parsedItems.length > 0) {
        if (importMode === 'upsert') {
          let updatedCount = 0;
          let addedCount = 0;
          setProjects((prev) => {
            const nextList = [...prev];
            const indexByName = new Map();
            nextList.forEach((item, idx) => {
              if (item && item.name) indexByName.set(String(item.name).trim(), idx);
            });

            const toPrepend = [];
            parsedItems.forEach(({ proj, rawMap }, idx) => {
              const matchIdx = indexByName.get(proj.name);
              if (matchIdx !== undefined) {
                const existing = nextList[matchIdx];
                const merged = { ...existing };

                if (rawMap.stage && rawMap.stage.trim()) merged.stage = proj.stage;
                if (rawMap.projectType && rawMap.projectType.trim()) merged.projectType = proj.projectType;
                if (rawMap.department && rawMap.department.trim()) {
                  merged.departments = proj.departments;
                  merged.department = proj.department;
                }
                if (rawMap.factory && rawMap.factory.trim()) merged.factory = proj.factory;
                if (rawMap.location && rawMap.location.trim()) merged.location = proj.location;
                if (rawMap.leadDate && rawMap.leadDate.trim()) merged.leadDate = proj.leadDate;
                if (rawMap.completedDate && rawMap.completedDate.trim()) merged.completedDate = proj.completedDate;
                if (merged.stage === STAGES.COMPLETED && !toDateInputValue(merged.completedDate)) {
                  merged.completedDate = merged.leadDate || new Date().toISOString().split('T')[0];
                }
                if (rawMap.purchaseAmount && rawMap.purchaseAmount.trim()) merged.purchaseAmount = proj.purchaseAmount;
                if (rawMap.stakeholders && rawMap.stakeholders.trim()) merged.stakeholders = proj.stakeholders;
                if (rawMap.scale && rawMap.scale.trim()) merged.scale = proj.scale;
                if (rawMap.sysScale && rawMap.sysScale.trim()) merged.sysScale = proj.sysScale;
                if (rawMap.etStatus && rawMap.etStatus.trim()) merged.etStatus = proj.etStatus;
                if (rawMap.background && rawMap.background.trim()) merged.background = proj.background;
                if (rawMap.needs && rawMap.needs.trim()) merged.needs = proj.needs;
                if (rawMap.isSuspended && rawMap.isSuspended.trim()) merged.isSuspended = proj.isSuspended;
                if (rawMap.progress && rawMap.progress.trim()) {
                  const newProgText = rawMap.progress.trim();
                  if (newProgText !== String(existing.progress || '').trim()) {
                    merged.progress = newProgText;
                    merged.progressHistory = [
                      ...(existing.progressHistory || []),
                      {
                        id: Date.now() + idx * 100,
                        text: newProgText,
                        date: new Date().toISOString().split('T')[0],
                        image: '',
                        isHighlight: false
                      }
                    ];
                  }
                }
                merged.date = formatToYMD(merged.completedDate || merged.leadDate || '');
                nextList[matchIdx] = merged;
                updatedCount++;
              } else {
                toPrepend.push(proj);
                addedCount++;
              }
            });

            return [...toPrepend, ...nextList];
          });
          showImportFeedback(`增量导入完成：更新 ${updatedCount} 条现有项目，新增 ${addedCount} 条项目`);
        } else {
          setProjects((prev) => [...parsedItems.map((x) => x.proj), ...prev]);
          showImportFeedback(`导入完成：新增 ${parsedItems.length} 条项目`);
        }
      }
      setIsImportModalOpen(false);
      e.target.value = '';
    };
    reader.readAsArrayBuffer(file);
  };

  const toggleSelectProject = (id) => {
    setSelectedIds(prev => 
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const handleSelectAll = (filteredProjects) => {
    const currentIds = filteredProjects.map(p => p.id);
    const allSelected = currentIds.length > 0 && currentIds.every(id => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds(prev => prev.filter(id => !currentIds.includes(id)));
    } else {
      const newIds = new Set([...selectedIds, ...currentIds]);
      setSelectedIds(Array.from(newIds));
    }
  };

  const handleBatchDelete = () => {
    if (selectedIds.length === 0) return;
    setIsDeleteConfirmOpen(true);
  };

  const confirmBatchDelete = () => {
    setProjects(prev => prev.filter(p => !selectedIds.includes(p.id)));
    setSelectedIds([]);
    setIsSelectionMode(false);
    setIsDeleteConfirmOpen(false);
  };

  const initialFormState = {
    name: '', stage: STAGES.EARLY_LEAD, projectType: '', department: DEPARTMENTS[0], departments: [DEPARTMENTS[0]], etStatus: '', leadDate: '', completedDate: '', factory: '',
    stakeholders: '', scale: '', location: '', imageUrl: '', sysScale: '',
    purchaseAmount: '', background: '', progress: '', needs: ''
  };
  const [formData, setFormData] = useState(initialFormState);

  const changeView = (newView, stage = null, project = null) => {
    setIsTransitioning(true);
    setIsSelectionMode(false);
    setSelectedIds([]);
    setIsDetailDeptOpen(false);
    setIsFormDeptOpen(false);
    setEditingProgressKey(null);
    setEditingProgressText('');
    if (newView === 'list') {
      if (stage) {
        setFilterStages([stage]);
      } else {
        setFilterStages(Object.values(STAGES));
      }
    }
    setTimeout(() => {
      setSelectedStage(stage);
      setSelectedProject(project);
      setDisplayView(newView);
      setCurrentView(newView);
      setIsTransitioning(false);
    }, 300);
  };

  const openUpdateModal = (project) => {
    setUpdateTargetProject(project);
    setUpdateFormData({ text: '', date: new Date().toISOString().split('T')[0], image: '', isHighlight: false });
    setIsUpdateModalOpen(true);
  };

  const closeUpdateModal = () => {
    setIsUpdateModalOpen(false);
    setUpdateTargetProject(null);
  };

  const handleUpdateFormChange = (e) => {
    const { name, value, type, checked } = e.target;
    setUpdateFormData(prev => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
  };

  const handleUpdateImageUpload = (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = async () => {
        const finalUrl = await uploadImageToServer(reader.result);
        setUpdateFormData(prev => ({ ...prev, image: finalUrl }));
      };
      reader.readAsDataURL(file);
    }
  };

  const submitUpdate = (e) => {
    e.preventDefault();
    if (!updateTargetProject) return;

    const newProgress = {
      id: Date.now(),
      text: updateFormData.text,
      date: updateFormData.date,
      image: updateFormData.image,
      isHighlight: Boolean(updateFormData.isHighlight)
    };

    setProjects(projects.map(p => {
      if (p.id === updateTargetProject.id) {
        return {
          ...p,
          progressHistory: [...(p.progressHistory || []), newProgress]
        };
      }
      return p;
    }));

    if (selectedProject && selectedProject.id === updateTargetProject.id) {
      setSelectedProject(prev => ({
        ...prev,
        progressHistory: [...(prev.progressHistory || []), newProgress]
      }));
    }

    closeUpdateModal();
  };

  const toggleProgressHighlight = (projectId, progressId) => {
    setProjects(prev => prev.map(p => {
      if (p.id !== projectId) return p;
      const updatedHistory = (p.progressHistory || []).map(item =>
        item.id === progressId ? { ...item, isHighlight: !item.isHighlight } : item
      );
      return { ...p, progressHistory: updatedHistory };
    }));

    if (selectedProject && selectedProject.id === projectId) {
      setSelectedProject(prev => ({
        ...prev,
        progressHistory: (prev.progressHistory || []).map(item =>
          item.id === progressId ? { ...item, isHighlight: !item.isHighlight } : item
        )
      }));
    }
  };

  const startEditProgress = (item, originalIdx) => {
    const key = item.id !== undefined ? `id-${item.id}` : `idx-${originalIdx}`;
    setEditingProgressKey(key);
    setEditingProgressText(item.text || '');
  };

  const cancelEditProgress = () => {
    setEditingProgressKey(null);
    setEditingProgressText('');
  };

  const saveEditProgress = (projectId, item, originalIdx) => {
    const trimmed = editingProgressText.trim();
    if (!trimmed) return;

    const updateHistoryList = (history = []) =>
      history.map((h, i) => {
        const isMatch = item.id !== undefined ? h.id === item.id : i === originalIdx;
        return isMatch ? { ...h, text: trimmed } : h;
      });

    setProjects(prev => prev.map(p => {
      if (p.id !== projectId) return p;
      return { ...p, progressHistory: updateHistoryList(p.progressHistory) };
    }));

    if (selectedProject && selectedProject.id === projectId) {
      setSelectedProject(prev => ({
        ...prev,
        progressHistory: updateHistoryList(prev.progressHistory)
      }));
    }

    setEditingProgressKey(null);
    setEditingProgressText('');
  };

  const deleteProgressItem = (projectId, item, originalIdx) => {
    const filterHistoryList = (history = []) =>
      history.filter((h, i) => (item.id !== undefined ? h.id !== item.id : i !== originalIdx));

    setProjects(prev => prev.map(p => {
      if (p.id !== projectId) return p;
      return { ...p, progressHistory: filterHistoryList(p.progressHistory) };
    }));

    if (selectedProject && selectedProject.id === projectId) {
      setSelectedProject(prev => ({
        ...prev,
        progressHistory: filterHistoryList(prev.progressHistory)
      }));
    }

    const currentKey = item.id !== undefined ? `id-${item.id}` : `idx-${originalIdx}`;
    if (editingProgressKey === currentKey) {
      setEditingProgressKey(null);
      setEditingProgressText('');
    }
  };

  const toggleSuspendProject = (projectId, e) => {
    if (e) e.stopPropagation();
    setProjects(prev => prev.map(p => 
      p.id === projectId ? { ...p, isSuspended: !p.isSuspended } : p
    ));
    if (selectedProject && selectedProject.id === projectId) {
      setSelectedProject(prev => ({ ...prev, isSuspended: !prev.isSuspended }));
    }
  };

  const clearAllHighlights = () => {
    setIsClearingHighlights(true);
    
    // 延迟执行数据清除，让擦除动画先播放完
    setTimeout(() => {
      setProjects(prev => prev.map(p => {
        if (!p.progressHistory || p.progressHistory.length === 0) return p;
        const hasHighlight = p.progressHistory.some(item => item.isHighlight);
        if (!hasHighlight) return p;
        return {
          ...p,
          progressHistory: p.progressHistory.map(item => ({
            ...item,
            isHighlight: false
          }))
        };
      }));

      if (selectedProject && selectedProject.progressHistory) {
        setSelectedProject(prev => ({
          ...prev,
          progressHistory: prev.progressHistory.map(item => ({
             ...item,
             isHighlight: false
          }))
        }));
      }
      setIsClearingHighlights(false);
    }, 450); // 450ms 匹配 CSS 动画时长
  };

  const highlightedProgressList = useMemo(() => {
    const list = [];
    projects.forEach(p => {
      if (Array.isArray(p.progressHistory)) {
        p.progressHistory.forEach(item => {
          if (item.isHighlight) {
            list.push({
              ...item,
              projectId: p.id,
              projectName: p.name,
              projectStage: p.stage,
              projectRef: p
            });
          }
        });
      }
    });

    const STAGE_PRIORITY = {
      [STAGES.COMPLETED]: 1,        
      [STAGES.PENDING_INSTALL]: 2,  
      [STAGES.IN_PROGRESS]: 3,      
      [STAGES.EARLY_LEAD]: 4,       
      [STAGES.LOST]: 5              
    };

    return list.sort((a, b) => {
      const priorityA = STAGE_PRIORITY[a.projectStage] || 99;
      const priorityB = STAGE_PRIORITY[b.projectStage] || 99;
      
      if (priorityA !== priorityB) {
        return priorityA - priorityB;
      }
      
      const idA = a.id || 0;
      const idB = b.id || 0;
      return idB - idA;
    });
  }, [projects]);

  const stats = useMemo(() => {
    const counts = {};
    Object.values(STAGES).forEach(s => counts[s] = 0);
    projects.forEach(p => {
      if (counts[p.stage] !== undefined) counts[p.stage]++;
    });
    return counts;
  }, [projects]);

  const chartData = useMemo(() => {
    return [
      { name: STAGES.COMPLETED, value: stats[STAGES.COMPLETED], color: THEME_COLORS.chartCompleted },
      { name: STAGES.PENDING_INSTALL, value: stats[STAGES.PENDING_INSTALL], color: THEME_COLORS.chartPending },
      { name: STAGES.IN_PROGRESS, value: stats[STAGES.IN_PROGRESS], color: THEME_COLORS.chartInProgress },
      { name: STAGES.EARLY_LEAD, value: stats[STAGES.EARLY_LEAD], color: THEME_COLORS.chartLead },
      { name: STAGES.LOST, value: stats[STAGES.LOST], color: THEME_COLORS.chartLost },
    ].filter(item => item.value > 0);
  }, [stats]);

  const departmentData = useMemo(() => {
    return DEPARTMENTS.map(dept => {
      const deptProjects = projects.filter(p => getProjectDepts(p).includes(dept));
      const dataObj = { name: dept, total: deptProjects.length, totalAnchor: 0 };
      Object.values(STAGES).forEach(stage => {
        dataObj[stage] = deptProjects.filter(p => p.stage === stage).length;
      });
      return dataObj;
    });
  }, [projects]);

  const departmentAmountData = useMemo(() => {
    return DEPARTMENTS.map(dept => {
      const deptProjects = projects.filter(p => {
        if (!getProjectDepts(p).includes(dept)) return false;
        if (p.stage !== STAGES.COMPLETED) return false;

        const rawCompleted = p.completedDate !== undefined ? p.completedDate : p.date;
        const projCompletedDate = toDateInputValue(rawCompleted);
        const rawLead = p.leadDate !== undefined ? p.leadDate : p.date;
        const projLeadDate = toDateInputValue(rawLead);

        if (!projCompletedDate) return false;

        if (amountStartDate) {
          if (!projLeadDate || projLeadDate < amountStartDate) return false;
        }

        if (amountEndDate) {
          if (projCompletedDate > amountEndDate) return false;
        }

        return true;
      });

      const totalAmount = deptProjects.reduce((sum, p) => {
        const val = parseFloat(sanitizeAmountInput(p.purchaseAmount));
        return sum + (isNaN(val) ? 0 : val);
      }, 0);

      return {
        name: dept,
        系统采购金额: Number(totalAmount.toFixed(2))
      };
    });
  }, [projects, amountStartDate, amountEndDate]);

  const renderDashboard = () => (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-4">
        <div 
          onClick={() => changeView('list')}
          className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 flex flex-col justify-between cursor-pointer hover:border-blue-300 hover:shadow-md transition-all group"
        >
          <div className="flex justify-between items-start">
            <div>
              <p className="text-sm text-gray-500 font-medium mb-1 group-hover:text-blue-600 transition-colors">总项目数</p>
              <h3 className="text-3xl font-bold text-slate-900">{projects.length}</h3>
            </div>
            <div className="p-3 bg-slate-50 text-slate-700 rounded-lg group-hover:bg-blue-600 group-hover:text-white transition-colors"><Activity size={24} /></div>
          </div>
        </div>
        
        <div 
          onClick={() => changeView('list', STAGES.COMPLETED)}
          className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 flex flex-col justify-between cursor-pointer hover:border-blue-300 hover:shadow-md transition-all group"
        >
          <div className="flex justify-between items-start">
            <div>
              <p className="text-sm text-gray-500 font-medium mb-1 group-hover:text-blue-600 transition-colors">已落地</p>
              <h3 className="text-3xl font-bold text-slate-900">{stats[STAGES.COMPLETED]}</h3>
            </div>
            <div className="p-3 bg-slate-50 text-slate-700 rounded-lg group-hover:bg-blue-600 group-hover:text-white transition-colors"><Target size={24} /></div>
          </div>
        </div>

        <div 
          onClick={() => changeView('list', STAGES.PENDING_INSTALL)}
          className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 flex flex-col justify-between cursor-pointer hover:border-blue-300 hover:shadow-md transition-all group"
        >
          <div className="flex justify-between items-start">
            <div>
              <p className="text-sm text-gray-500 font-medium mb-1 group-hover:text-blue-600 transition-colors">待落地</p>
              <h3 className="text-3xl font-bold text-slate-900">{stats[STAGES.PENDING_INSTALL]}</h3>
            </div>
            <div className="p-3 bg-slate-50 text-slate-700 rounded-lg group-hover:bg-blue-600 group-hover:text-white transition-colors"><Zap size={24} /></div>
          </div>
        </div>

        <div 
          onClick={() => changeView('list', STAGES.IN_PROGRESS)}
          className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 flex flex-col justify-between cursor-pointer hover:border-blue-300 hover:shadow-md transition-all group"
        >
          <div className="flex justify-between items-start">
            <div>
              <p className="text-sm text-gray-500 font-medium mb-1 group-hover:text-blue-600 transition-colors">推进中</p>
              <h3 className="text-3xl font-bold text-slate-900">{stats[STAGES.IN_PROGRESS]}</h3>
            </div>
            <div className="p-3 bg-slate-50 text-slate-700 rounded-lg group-hover:bg-blue-600 group-hover:text-white transition-colors"><Building size={24} /></div>
          </div>
        </div>

        <div 
          onClick={() => changeView('list', STAGES.EARLY_LEAD)}
          className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 flex flex-col justify-between cursor-pointer hover:border-blue-300 hover:shadow-md transition-all group"
        >
          <div className="flex justify-between items-start">
            <div>
              <p className="text-sm text-gray-500 font-medium mb-1 group-hover:text-blue-600 transition-colors">早期线索</p>
              <h3 className="text-3xl font-bold text-slate-900">{stats[STAGES.EARLY_LEAD]}</h3>
            </div>
            <div className="p-3 bg-slate-50 text-slate-700 rounded-lg group-hover:bg-blue-600 group-hover:text-white transition-colors"><Compass size={24} /></div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
        <div className="md:col-span-2 bg-white p-6 rounded-xl shadow-sm border border-gray-100 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-lg font-bold text-slate-900">项目阶段分布</h3>
            <span className="text-xs text-slate-400">按当前阶段统计</span>
          </div>
          {(() => {
            const totalCount = projects.length;
            const legendItems = [
              { name: STAGES.COMPLETED, short: '已落地', value: stats[STAGES.COMPLETED] || 0, color: THEME_COLORS.chartCompleted },
              { name: STAGES.PENDING_INSTALL, short: '待落地', value: stats[STAGES.PENDING_INSTALL] || 0, color: THEME_COLORS.chartPending },
              { name: STAGES.IN_PROGRESS, short: '推进中', value: stats[STAGES.IN_PROGRESS] || 0, color: THEME_COLORS.chartInProgress },
              { name: STAGES.EARLY_LEAD, short: '早期线索', value: stats[STAGES.EARLY_LEAD] || 0, color: THEME_COLORS.chartLead },
              { name: STAGES.LOST, short: '已流失', value: stats[STAGES.LOST] || 0, color: THEME_COLORS.chartLost },
            ];
            const completedRate = totalCount > 0 ? Math.round(((stats[STAGES.COMPLETED] || 0) / totalCount) * 100) : 0;
            const activeCount = (stats[STAGES.PENDING_INSTALL] || 0) + (stats[STAGES.IN_PROGRESS] || 0) + (stats[STAGES.EARLY_LEAD] || 0);
            return (
              <>
                <div className="flex flex-col sm:flex-row items-center justify-center gap-4 my-auto py-2">
                  <div className="relative w-[176px] h-[176px] shrink-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={chartData}
                          cx="50%"
                          cy="50%"
                          innerRadius={54}
                          outerRadius={76}
                          paddingAngle={0}
                          stroke="#ffffff"
                          strokeWidth={1.5}
                          dataKey="value"
                          onClick={(data) => changeView('list', data.name)}
                          cursor="pointer"
                          isAnimationActive={true}
                        >
                          {chartData.map((entry, index) => (
                            <Cell key={'cell-' + index} fill={entry.color} className="hover:opacity-85 transition-opacity outline-none" />
                          ))}
                        </Pie>
                        <RechartsTooltip
                          contentStyle={{
                            backgroundColor: 'rgba(15, 23, 42, 0.94)',
                            border: 'none',
                            borderRadius: '8px',
                            padding: '6px 10px',
                            fontSize: '12px',
                            color: '#ffffff',
                            boxShadow: '0 4px 12px rgba(15, 23, 42, 0.18)'
                          }}
                          itemStyle={{ color: '#ffffff', padding: 0 }}
                          formatter={(value, name) => [
                            `${value} 项 (${totalCount > 0 ? Math.round((value / totalCount) * 100) : 0}%)`,
                            name
                          ]}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-2xl font-bold text-slate-900 leading-none" style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {totalCount}
                      </span>
                      <span className="text-[11px] text-slate-400 mt-1">项目总数</span>
                    </div>
                  </div>

                  <div className="flex-1 w-full min-w-[132px] space-y-1.5">
                    {legendItems.map((item) => {
                      const pct = totalCount > 0 ? Math.round((item.value / totalCount) * 100) : 0;
                      return (
                        <button
                          key={item.name}
                          type="button"
                          onClick={() => changeView('list', item.name)}
                          title={`${item.name}：${item.value} 项（点击查看列表）`}
                          className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer text-left"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                            <span className="text-xs font-medium text-slate-700 truncate">{item.short}</span>
                          </div>
                          <div className="flex items-baseline gap-1.5 shrink-0" style={{ fontVariantNumeric: 'tabular-nums' }}>
                            <span className="text-xs font-semibold text-slate-900">{item.value}</span>
                            <span className="text-[11px] text-slate-400 w-8 text-right">{pct}%</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-3 mt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-400">
                  <span>
                    已落地占比 <strong className="text-slate-700 font-semibold" style={{ fontVariantNumeric: 'tabular-nums' }}>{completedRate}%</strong>
                  </span>
                  <span>
                    活跃推进 <strong className="text-slate-700 font-semibold" style={{ fontVariantNumeric: 'tabular-nums' }}>{activeCount}</strong> 项
                  </span>
                </div>
              </>
            );
          })()}
        </div>

        <div className="md:col-span-3 bg-white p-6 rounded-xl shadow-sm border border-gray-100 flex flex-col justify-between">
          <div className="flex justify-between items-center mb-3 flex-wrap gap-2">
            <div className="flex items-center gap-3">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setIsDeptChartMenuOpen(!isDeptChartMenuOpen)}
                  className="flex items-center gap-1.5 text-lg font-bold text-slate-900 hover:text-blue-600 transition-colors cursor-pointer group focus:outline-none"
                  title="点击切换图表视图"
                >
                  <span>{deptChartView === 'count' ? '部门项目占有情况' : '部门系统采购金额'}</span>
                  <span className={`p-1 rounded-md transition-colors ${isDeptChartMenuOpen ? 'bg-blue-50 text-blue-600' : 'text-slate-400 group-hover:bg-slate-100 group-hover:text-blue-600'}`}>
                    <ChevronDown size={18} className={`transition-transform duration-200 ${isDeptChartMenuOpen ? 'rotate-180' : ''}`} />
                  </span>
                </button>

                {isDeptChartMenuOpen && (
                  <>
                    <div className="fixed inset-0 z-20" onClick={() => setIsDeptChartMenuOpen(false)}></div>
                    <div className="absolute left-0 mt-2 w-48 bg-white border border-gray-200 rounded-xl shadow-xl z-30 p-1.5 space-y-1 animate-in fade-in zoom-in-95 duration-150">
                      <button
                        type="button"
                        onClick={() => {
                          setDeptChartView('count');
                          setIsDeptChartMenuOpen(false);
                        }}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                          deptChartView === 'count'
                            ? 'bg-blue-50 text-blue-700 font-semibold'
                            : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span>部门项目占有情况</span>
                        {deptChartView === 'count' && <Check size={14} className="text-blue-600" strokeWidth={2.5} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDeptChartView('amount');
                          setIsDeptChartMenuOpen(false);
                        }}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                          deptChartView === 'amount'
                            ? 'bg-blue-50 text-blue-700 font-semibold'
                            : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span>部门系统采购金额</span>
                        {deptChartView === 'amount' && <Check size={14} className="text-blue-600" strokeWidth={2.5} />}
                      </button>
                    </div>
                  </>
                )}
              </div>

              {deptChartView === 'amount' && (
                <button
                  type="button"
                  onClick={() => setIsAmountFilterOpen(!isAmountFilterOpen)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 border cursor-pointer ${
                    isAmountFilterOpen || Boolean(amountStartDate || amountEndDate)
                      ? 'bg-blue-50 text-blue-600 border-blue-200 shadow-sm font-semibold'
                      : 'bg-white text-slate-600 border-gray-200 hover:bg-slate-50'
                  }`}
                  title="点击筛选采购金额统计的时间范围（仅统计已落地项目）"
                >
                  <Filter size={13} />
                  <span>时间筛选</span>
                  {(amountStartDate || amountEndDate) && <span className="w-1.5 h-1.5 rounded-full bg-blue-600"></span>}
                </button>
              )}
            </div>

            <button 
              onClick={() => changeView('list')}
              className="text-sm text-blue-600 hover:text-blue-800 font-medium flex items-center"
            >
              查看全部 <ChevronLeft className="w-4 h-4 ml-1 rotate-180" />
            </button>
          </div>

          {deptChartView === 'amount' && isAmountFilterOpen && (
            <div className="mb-3 p-3 bg-slate-50 rounded-lg border border-slate-200 flex items-center flex-wrap gap-3 text-xs animate-in fade-in duration-150">
              <span className="font-bold text-slate-700">已落地项目时间段：</span>
              <div className="flex items-center gap-1.5 bg-white px-2 py-1 rounded border border-gray-200 shadow-sm">
                <span className="text-slate-400">起始(线索):</span>
                <input
                  type="date"
                  value={amountStartDate}
                  onChange={(e) => setAmountStartDate(e.target.value)}
                  className="text-slate-800 font-medium bg-transparent focus:outline-none cursor-pointer"
                />
              </div>
              <span>至</span>
              <div className="flex items-center gap-1.5 bg-white px-2 py-1 rounded border border-gray-200 shadow-sm">
                <span className="text-slate-400">结束(落地):</span>
                <input
                  type="date"
                  value={amountEndDate}
                  onChange={(e) => setAmountEndDate(e.target.value)}
                  className="text-slate-800 font-medium bg-transparent focus:outline-none cursor-pointer"
                />
              </div>
              {(amountStartDate || amountEndDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setAmountStartDate('');
                    setAmountEndDate('');
                  }}
                  className="text-blue-600 underline font-medium cursor-pointer"
                >
                  清空
                </button>
              )}
              <span className="text-[10px] text-gray-400 ml-auto">
                *仅统计已落地阶段且有落地时间的项目
              </span>
            </div>
          )}

          <div className="h-[310px] dept-chart-wrapper">
            <style>{`
              .dept-chart-wrapper .recharts-yAxis .recharts-cartesian-axis-tick-value {
                font-size: 11px;
                fill: #475569;
              }
              .dept-chart-wrapper .recharts-xAxis .recharts-cartesian-axis-tick-value {
                font-size: 11px;
                fill: #94a3b8;
              }
            `}</style>
            <ResponsiveContainer width="100%" height="100%">
              {deptChartView === 'count' ? (
                <BarChart
                  layout="vertical"
                  data={departmentData}
                  margin={{ top: 4, right: 32, left: 4, bottom: 4 }}
                  barCategoryGap="24%"
                  onClick={(e) => {
                    if (e && e.activeLabel) {
                      setModalDepartment(e.activeLabel);
                      setModalStartDate('');
                      setModalEndDate('');
                      setIsModalTimeFilterOpen(false);
                    }
                  }}
                  cursor="pointer"
                >
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                  <XAxis
                    type="number"
                    allowDecimals={false}
                    axisLine={false}
                    tickLine={false}
                    fontSize={11}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={92}
                    axisLine={false}
                    tickLine={false}
                    interval={0}
                    fontSize={11}
                  />
                  <RechartsTooltip
                    cursor={{ fill: 'rgba(241, 245, 249, 0.7)' }}
                    content={({ active, payload, label }) => {
                      if (!active || !payload || !payload.length) return null;
                      const validItems = payload.filter((item) => item.dataKey !== 'totalAnchor' && item.value > 0);
                      const rowTotal = payload[0]?.payload?.total ?? validItems.reduce((s, x) => s + (Number(x.value) || 0), 0);
                      return (
                        <div className="bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl shadow-lg px-3 py-2.5 text-xs min-w-[180px]">
                          <div className="font-semibold text-slate-900 pb-1.5 mb-1.5 border-b border-slate-100 flex items-center justify-between gap-3">
                            <span>{label}</span>
                            <span className="text-slate-500 font-medium">共 {rowTotal} 项</span>
                          </div>
                          {validItems.length === 0 ? (
                            <div className="text-slate-400">暂无项目</div>
                          ) : (
                            <div className="space-y-1">
                              {validItems.map((item) => (
                                <div key={item.dataKey} className="flex items-center justify-between gap-3">
                                  <span className="flex items-center gap-1.5 text-slate-600">
                                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: item.color }} />
                                    <span>{item.name}</span>
                                  </span>
                                  <span className="font-semibold text-slate-800" style={{ fontVariantNumeric: 'tabular-nums' }}>
                                    {item.value}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                          <div className="mt-1.5 pt-1.5 border-t border-slate-100 text-[10px] text-slate-400">
                            点击该部门查看专属下钻看板
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey={STAGES.COMPLETED} name={STAGES.COMPLETED} stackId="a" fill={THEME_COLORS.chartCompleted} barSize={13} stroke="#ffffff" strokeWidth={0.8} isAnimationActive={true} />
                  <Bar dataKey={STAGES.PENDING_INSTALL} name={STAGES.PENDING_INSTALL} stackId="a" fill={THEME_COLORS.chartPending} barSize={13} stroke="#ffffff" strokeWidth={0.8} isAnimationActive={true} />
                  <Bar dataKey={STAGES.IN_PROGRESS} name={STAGES.IN_PROGRESS} stackId="a" fill={THEME_COLORS.chartInProgress} barSize={13} stroke="#ffffff" strokeWidth={0.8} isAnimationActive={true} />
                  <Bar dataKey={STAGES.EARLY_LEAD} name={STAGES.EARLY_LEAD} stackId="a" fill={THEME_COLORS.chartLead} barSize={13} stroke="#ffffff" strokeWidth={0.8} isAnimationActive={true} />
                  <Bar dataKey={STAGES.LOST} name={STAGES.LOST} stackId="a" fill={THEME_COLORS.chartLost} barSize={13} stroke="#ffffff" strokeWidth={0.8} isAnimationActive={true} />
                  <Bar dataKey="totalAnchor" stackId="a" fill="transparent" barSize={13} isAnimationActive={false}>
                    <LabelList
                      dataKey="total"
                      position="right"
                      offset={6}
                      style={{ fontSize: '11px', fontWeight: 600, fill: '#64748b' }}
                      formatter={(val) => (val > 0 ? val : '')}
                    />
                  </Bar>
                </BarChart>
              ) : (
                <BarChart
                  layout="vertical"
                  data={departmentAmountData}
                  margin={{ top: 4, right: 64, left: 4, bottom: 4 }}
                  barCategoryGap="24%"
                  onClick={(e) => {
                    if (e && e.activeLabel) {
                      setModalDepartment(e.activeLabel);
                      setModalStartDate('');
                      setModalEndDate('');
                      setIsModalTimeFilterOpen(false);
                    }
                  }}
                  cursor="pointer"
                >
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                  <XAxis
                    type="number"
                    axisLine={false}
                    tickLine={false}
                    fontSize={10}
                    tickFormatter={(val) => val >= 10000 ? `￥${(val / 10000).toFixed(0)}万` : `￥${val}`}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={92}
                    axisLine={false}
                    tickLine={false}
                    interval={0}
                    fontSize={11}
                  />
                  <RechartsTooltip
                    cursor={{ fill: 'rgba(241, 245, 249, 0.7)' }}
                    contentStyle={{
                      backgroundColor: 'rgba(255, 255, 255, 0.96)',
                      border: '1px solid #e2e8f0',
                      borderRadius: '10px',
                      fontSize: '12px',
                      boxShadow: '0 4px 12px rgba(15, 23, 42, 0.1)'
                    }}
                    formatter={(value) => [`￥${Number(value).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}（元）`, '已落地系统采购金额']}
                  />
                  <Bar
                    dataKey="系统采购金额"
                    name="系统采购金额 (元)"
                    fill={THEME_COLORS.blue}
                    radius={[0, 4, 4, 0]}
                    barSize={13}
                    isAnimationActive={true}
                  >
                    <LabelList
                      dataKey="系统采购金额"
                      position="right"
                      offset={6}
                      style={{ fontSize: '10px', fontWeight: 600, fill: '#64748b' }}
                      formatter={(val) => (val > 0 ? (val >= 10000 ? `￥${(val / 10000).toFixed(1)}万` : `￥${val}`) : '')}
                    />
                  </Bar>
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 overflow-x-hidden">
        <div className="flex justify-between items-center mb-4">
          <div className="flex items-center gap-2.5">
            <h3 className="text-lg font-bold text-slate-900">近期关键进展</h3>
            <div className="flex items-center gap-1">
              <span className="px-2 py-0.5 text-xs font-semibold bg-blue-50 text-blue-600 rounded-full">
                {highlightedProgressList.length}
              </span>
              {highlightedProgressList.length > 0 && (
                <button
                  onClick={clearAllHighlights}
                  disabled={isClearingHighlights}
                  className={`p-1 ml-1 transition-all rounded-md flex items-center justify-center ${
                    isClearingHighlights
                      ? 'text-amber-500 bg-amber-50 opacity-80 cursor-not-allowed'
                      : 'text-slate-400 hover:text-amber-600 hover:bg-amber-50'
                  }`}
                  title="一键取消所有进展的高亮展示（不会删除原进展数据）"
                >
                  <Eraser size={14} className={isClearingHighlights ? 'animate-bounce' : ''} />
                </button>
              )}
            </div>
          </div>
          <span className="text-xs text-gray-400">在项目「更新进展」中勾选“是否高亮”即可同步至此</span>
        </div>

        {highlightedProgressList.length === 0 && !isClearingHighlights ? (
          <div className="py-10 text-center bg-slate-50/70 rounded-lg border border-dashed border-slate-200">
            <p className="text-sm text-gray-500">暂无高亮的关键进展</p>
            <p className="text-xs text-gray-400 mt-1">前往「全部项目」点击右侧「更新进展」并勾选「是否高亮」即可在此处展示</p>
          </div>
        ) : (
          <div className={`max-h-[320px] overflow-y-auto overflow-x-hidden pr-2 custom-scrollbar divide-y divide-gray-100 w-full transition-all duration-[450ms] ease-in-out transform ${
            isClearingHighlights ? 'opacity-0 translate-x-12 scale-95 blur-[2px]' : 'opacity-100 translate-x-0 scale-100 blur-0'
          }`}>
            <style>{`
              .custom-scrollbar::-webkit-scrollbar {
                width: 6px;
              }
              .custom-scrollbar::-webkit-scrollbar-track {
                background: #f8fafc;
                border-radius: 4px;
              }
              .custom-scrollbar::-webkit-scrollbar-thumb {
                background: #cbd5e1;
                border-radius: 4px;
              }
              .custom-scrollbar::-webkit-scrollbar-thumb:hover {
                background: #94a3b8;
              }
            `}</style>
            {highlightedProgressList.map((item) => (
              <div
                key={`${item.projectId}-${item.id}`}
                onClick={() => changeView('detail', null, item.projectRef)}
                className="py-3.5 first:pt-1 last:pb-1 px-3 -mx-3 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer group w-full overflow-x-hidden"
              >
                <div className="flex items-center justify-between gap-4 mb-1.5">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1 pr-2">
                    <span
                      className="w-3 h-3 rounded-full flex-shrink-0 shadow-sm"
                      style={{ backgroundColor: STAGE_COLOR_MAP[item.projectStage] || THEME_COLORS.chartLead }}
                      title={item.projectStage}
                    ></span>
                    <span className="text-sm font-bold text-slate-900 group-hover:text-blue-600 transition-colors truncate">
                      {item.projectName}
                    </span>
                  </div>
                  <span className="text-xs text-gray-400 flex-shrink-0 font-medium">
                    {item.date}
                  </span>
                </div>
                <div className="pl-5 pr-2">
                  <p className="text-sm text-slate-600 whitespace-pre-wrap leading-relaxed break-words overflow-hidden">
                    {item.text}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
        <div className="flex justify-between items-center mb-4">
          <div className="flex items-center gap-2.5">
            <h3 className="text-lg font-bold text-slate-900">待办</h3>
            <span className="px-2 py-0.5 text-xs font-semibold bg-blue-50 text-blue-600 rounded-full">
              {todos.filter(t => !t.completed).length} / {todos.length}
            </span>
          </div>
          <button
            onClick={openTodoModal}
            className="px-3.5 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-medium hover:bg-slate-800 transition-colors flex items-center gap-1.5 shadow-sm"
          >
            <Plus size={14} />
            添加待办
          </button>
        </div>

        {todos.length === 0 ? (
          <div
            onClick={openTodoModal}
            className="py-10 text-center bg-slate-50/70 rounded-lg border border-dashed border-slate-200 cursor-pointer hover:border-blue-300 hover:bg-blue-50/20 transition-all group"
          >
            <p className="text-sm text-gray-500 group-hover:text-blue-600 font-medium transition-colors">+ 点击此处直接添加待办事项</p>
            <p className="text-xs text-gray-400 mt-1">支持关联一个或多个项目、指派责任人并设定截止时间</p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {todos.map((todo) => {
              const linkedProjects = (todo.projectIds || [])
                .map(id => projects.find(p => p.id === id) || (todo.projectSnapshots || []).find(s => s.id === id))
                .filter(Boolean);

              return (
                <div
                  key={todo.id}
                  onClick={() => toggleTodoComplete(todo.id)}
                  className={`py-4 first:pt-1 last:pb-1 px-3 -mx-3 rounded-lg transition-all duration-300 cursor-pointer group ${
                    todo.completed ? 'bg-slate-50/60' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-4 mb-2">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="relative inline-flex items-center flex-wrap gap-x-3 gap-y-1 max-w-full overflow-hidden py-0.5">
                        {linkedProjects.length > 0 ? (
                          <div className="flex items-center flex-wrap gap-2.5">
                            {linkedProjects.map((proj, idx) => (
                              <span key={proj.id || idx} className="inline-flex items-center gap-2">
                                <span
                                  className={`w-3 h-3 rounded-full flex-shrink-0 shadow-sm transition-transform duration-300 ${
                                    todo.completed ? 'scale-90 opacity-60' : ''
                                  }`}
                                  style={{ backgroundColor: STAGE_COLOR_MAP[proj.stage] || THEME_COLORS.chartLead }}
                                  title={proj.stage}
                                ></span>
                                <span
                                  onClick={(e) => {
                                    const realProj = projects.find(p => p.id === proj.id);
                                    if (realProj) {
                                      e.stopPropagation();
                                      changeView('detail', null, realProj);
                                    }
                                  }}
                                  className={`text-sm font-bold transition-colors duration-300 ${
                                    todo.completed
                                      ? 'text-slate-400'
                                      : 'text-slate-900 hover:text-blue-600'
                                  }`}
                                >
                                  {proj.name}
                                </span>
                                {idx < linkedProjects.length - 1 && (
                                  <span className="text-slate-300 text-xs">、</span>
                                )}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-2">
                            <span className="w-3 h-3 rounded-full flex-shrink-0 bg-slate-300"></span>
                            <span className={`text-sm font-bold transition-colors duration-300 ${todo.completed ? 'text-slate-400' : 'text-slate-700'}`}>
                              通用待办（未关联项目）
                            </span>
                          </span>
                        )}

                        {todo.dueDate && (
                          <span className={`text-xs font-medium inline-flex items-center gap-1 transition-colors duration-300 ${
                            todo.completed ? 'text-slate-400' : 'text-blue-600 bg-blue-50/80 px-2 py-0.5 rounded'
                          }`}>
                            <Calendar size={12} />
                            截止：{todo.dueDate}
                          </span>
                        )}

                        {todo.assignee && (
                          <span className={`text-xs inline-flex items-center gap-1 transition-colors duration-300 ${
                            todo.completed ? 'text-slate-400' : 'text-slate-500 bg-slate-100 px-2 py-0.5 rounded'
                          }`}>
                            <User size={12} />
                            {todo.assignee}
                          </span>
                        )}

                        <span
                          className={`pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 h-[1.5px] bg-slate-400 transition-all duration-500 ease-out ${
                            todo.completed ? 'w-full opacity-100' : 'w-0 opacity-0'
                          }`}
                        />
                      </div>

                      <span
                        className={`inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full transition-all duration-300 transform flex-shrink-0 ${
                          todo.completed
                            ? 'opacity-100 scale-100 translate-x-0'
                            : 'opacity-0 scale-75 -translate-x-2 pointer-events-none w-0 px-0 border-0 overflow-hidden'
                        }`}
                      >
                        <Check size={11} strokeWidth={3} />
                        已完成
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={(e) => deleteTodoItem(todo.id, e)}
                        className="opacity-0 group-hover:opacity-100 p-1 text-gray-300 hover:text-red-500 transition-all rounded"
                        title="删除该条待办"
                      >
                        <Trash2 size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleTodoComplete(todo.id)}
                        className={`w-5 h-5 rounded-md border flex items-center justify-center transition-all duration-300 cursor-pointer ${
                          todo.completed
                            ? 'bg-emerald-500 border-emerald-500 text-white scale-110 shadow-sm shadow-emerald-200'
                            : 'border-gray-300 bg-white hover:border-blue-500 hover:scale-105'
                        }`}
                        title={todo.completed ? '取消完成' : '标记为已完成'}
                      >
                        <Check
                          size={13}
                          strokeWidth={3}
                          className={`transition-all duration-300 transform ${
                            todo.completed ? 'scale-100 opacity-100' : 'scale-0 opacity-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  <div className="pl-5 pr-8">
                    <div className="relative inline-block max-w-full">
                      <p
                        className={`text-sm whitespace-pre-wrap leading-relaxed break-words transition-colors duration-300 ${
                          todo.completed ? 'text-slate-400' : 'text-slate-600'
                        }`}
                      >
                        {todo.text}
                      </p>
                      <span
                        className={`pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 h-[1.5px] bg-slate-400 transition-all duration-500 ease-out delay-75 ${
                          todo.completed ? 'w-full opacity-100' : 'w-0 opacity-0'
                        }`}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {renderDepartmentModal()}
    </div>
  );

  const renderDepartmentModal = () => {
    if (!modalDepartment) return null;

    const deptProjects = projects.filter(p => getProjectDepts(p).includes(modalDepartment));
    const totalCount = deptProjects.length;

    const stageCountData = [
      { name: '项目总数', value: totalCount, fill: THEME_COLORS.chartCompleted },
      { name: STAGES.COMPLETED, value: deptProjects.filter(p => p.stage === STAGES.COMPLETED).length, fill: STAGE_COLOR_MAP[STAGES.COMPLETED] },
      { name: STAGES.PENDING_INSTALL, value: deptProjects.filter(p => p.stage === STAGES.PENDING_INSTALL).length, fill: STAGE_COLOR_MAP[STAGES.PENDING_INSTALL] },
      { name: STAGES.IN_PROGRESS, value: deptProjects.filter(p => p.stage === STAGES.IN_PROGRESS).length, fill: STAGE_COLOR_MAP[STAGES.IN_PROGRESS] },
      { name: STAGES.EARLY_LEAD, value: deptProjects.filter(p => p.stage === STAGES.EARLY_LEAD).length, fill: STAGE_COLOR_MAP[STAGES.EARLY_LEAD] },
      { name: STAGES.LOST, value: deptProjects.filter(p => p.stage === STAGES.LOST).length, fill: STAGE_COLOR_MAP[STAGES.LOST] },
    ].filter(i => i.value > 0);

    const completedDeptProjects = deptProjects.filter(p => p.stage === STAGES.COMPLETED);
    const completedTypeMap = {};
    completedDeptProjects.forEach(p => {
      const t = p.projectType && p.projectType.trim() !== '' ? p.projectType : '未选定类型';
      completedTypeMap[t] = (completedTypeMap[t] || 0) + 1;
    });
    const completedTypePieData = Object.keys(completedTypeMap).map((k, i) => ({
      name: k,
      value: completedTypeMap[k],
      color: TYPE_COLORS[i % TYPE_COLORS.length]
    }));

    const uncompletedDeptProjects = deptProjects.filter(p => p.stage !== STAGES.COMPLETED);
    const uncompletedTypeMap = {};
    uncompletedDeptProjects.forEach(p => {
      const t = p.projectType && p.projectType.trim() !== '' ? p.projectType : '未选定类型';
      uncompletedTypeMap[t] = (uncompletedTypeMap[t] || 0) + 1;
    });
    const uncompletedTypePieData = Object.keys(uncompletedTypeMap).map((k, i) => ({
      name: k,
      value: uncompletedTypeMap[k],
      color: BLUE_TYPE_COLORS[i % BLUE_TYPE_COLORS.length]
    }));

    const filteredCompletedForAmount = completedDeptProjects.filter(p => {
      const rawCompleted = p.completedDate !== undefined ? p.completedDate : p.date;
      const projCompletedDate = toDateInputValue(rawCompleted);
      const rawLead = p.leadDate !== undefined ? p.leadDate : p.date;
      const projLeadDate = toDateInputValue(rawLead);

      if (!projCompletedDate) return false;

      if (modalStartDate) {
        if (!projLeadDate || projLeadDate < modalStartDate) return false;
      }
      if (modalEndDate) {
        if (projCompletedDate > modalEndDate) return false;
      }
      return true;
    });

    const typeAmountMap = {};
    PROJECT_TYPES.forEach(t => { typeAmountMap[t] = 0; });
    typeAmountMap['未选定类型'] = 0;

    filteredCompletedForAmount.forEach(p => {
      const t = p.projectType && p.projectType.trim() !== '' ? p.projectType : '未选定类型';
      const val = parseFloat(sanitizeAmountInput(p.purchaseAmount));
      typeAmountMap[t] = (typeAmountMap[t] || 0) + (isNaN(val) ? 0 : val);
    });

    const salesBarData = Object.keys(typeAmountMap).map(t => ({
      name: t,
      采购金额: Number(typeAmountMap[t].toFixed(2))
    })).filter(i => i.采购金额 > 0);

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4 overflow-y-auto">
        <div className="bg-white rounded-2xl shadow-2xl border border-gray-100 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
          
          <div className="p-5 border-b border-gray-100 bg-slate-50 flex justify-between items-center flex-shrink-0">
            <div>
              <h3 className="text-xl font-bold text-slate-900">{modalDepartment}看板</h3>
              <p className="text-xs text-gray-500 mt-0.5">该部门项目总数：<span className="font-bold text-blue-600">{totalCount}</span> 个</p>
            </div>
            <button
              onClick={() => setModalDepartment(null)}
              className="p-2 text-gray-400 hover:text-slate-700 hover:bg-gray-200/60 rounded-full transition-colors cursor-pointer"
            >
              <X size={20} />
            </button>
          </div>

          <div className="p-6 overflow-y-auto space-y-6 custom-scrollbar">
            
            <div className="bg-slate-50/60 p-5 rounded-xl border border-slate-200/60 shadow-sm">
              <h4 className="text-sm font-bold text-slate-900 mb-3 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                1. 项目总数及阶段分布
              </h4>
              <div className="h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={stageCountData} layout="vertical" margin={{ left: 20, right: 30, top: 5, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                    <XAxis type="number" allowDecimals={false} axisLine={false} tickLine={false} fontSize={11} />
                    <YAxis dataKey="name" type="category" axisLine={false} tickLine={false} fontSize={12} width={120} />
                    <RechartsTooltip />
                    <Bar dataKey="value" name="数量" radius={[0, 4, 4, 0]}>
                      {stageCountData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.fill} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              
              <div className="bg-slate-50/60 p-5 rounded-xl border border-slate-200/60 shadow-sm flex flex-col justify-between">
                <h4 className="text-sm font-bold text-slate-900 mb-2 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                  2A. 已落地项目屏体类型占比
                </h4>
                {completedTypePieData.length === 0 ? (
                  <div className="h-56 flex items-center justify-center text-xs text-gray-400">暂无已落地项目数据</div>
                ) : (
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={completedTypePieData}
                          cx="50%"
                          cy="50%"
                          outerRadius={75}
                          innerRadius={35}
                          paddingAngle={4}
                          dataKey="value"
                          label={({ name, value }) => `${name}: ${value}个`}
                        >
                          {completedTypePieData.map((entry, index) => (
                            <Cell key={`comp-pie-${index}`} fill={entry.color} />
                          ))}
                        </Pie>
                        <RechartsTooltip />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div className="bg-slate-50/60 p-5 rounded-xl border border-slate-200/60 shadow-sm flex flex-col justify-between">
                <h4 className="text-sm font-bold text-slate-900 mb-2 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-blue-500"></span>
                  2B. 未落地项目屏体类型占比
                </h4>
                {uncompletedTypePieData.length === 0 ? (
                  <div className="h-56 flex items-center justify-center text-xs text-gray-400">暂无未落地项目数据</div>
                ) : (
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={uncompletedTypePieData}
                          cx="50%"
                          cy="50%"
                          outerRadius={75}
                          innerRadius={35}
                          paddingAngle={4}
                          dataKey="value"
                          label={({ name, value }) => `${name}: ${value}个`}
                        >
                          {uncompletedTypePieData.map((entry, index) => (
                            <Cell key={`uncomp-pie-${index}`} fill={entry.color} />
                          ))}
                        </Pie>
                        <RechartsTooltip />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

            </div>

            <div className="bg-slate-50/60 p-5 rounded-xl border border-slate-200/60 shadow-sm">
              <div className="flex justify-between items-center mb-4 flex-wrap gap-2">
                <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-600"></span>
                  3. 已落地项目各类型屏体销售金额统计 (元)
                </h4>
                
                <button
                  type="button"
                  onClick={() => setIsModalTimeFilterOpen(!isModalTimeFilterOpen)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 border cursor-pointer ${
                    isModalTimeFilterOpen || Boolean(modalStartDate || modalEndDate)
                      ? 'bg-blue-50 text-blue-600 border-blue-200 shadow-sm font-semibold'
                      : 'bg-white text-slate-600 border-gray-200 hover:bg-slate-50'
                  }`}
                  title="筛选已落地项目统计的时间范围"
                >
                  <Filter size={13} />
                  <span>时间筛选</span>
                  {(modalStartDate || modalEndDate) && <span className="w-1.5 h-1.5 rounded-full bg-blue-600"></span>}
                </button>
              </div>

              {isModalTimeFilterOpen && (
                <div className="mb-4 p-3 bg-white rounded-lg border border-slate-200 flex items-center flex-wrap gap-3 text-xs animate-in fade-in duration-150">
                  <span className="font-bold text-slate-700">已落地项目时间段：</span>
                  <div className="flex items-center gap-1.5 bg-slate-50 px-2 py-1 rounded border border-gray-200 shadow-sm">
                    <span className="text-slate-400">起始(线索):</span>
                    <input
                      type="date"
                      value={modalStartDate}
                      onChange={(e) => setModalStartDate(e.target.value)}
                      className="text-slate-800 font-medium bg-transparent focus:outline-none cursor-pointer"
                    />
                  </div>
                  <span>至</span>
                  <div className="flex items-center gap-1.5 bg-slate-50 px-2 py-1 rounded border border-gray-200 shadow-sm">
                    <span className="text-slate-400">结束(落地):</span>
                    <input
                      type="date"
                      value={modalEndDate}
                      onChange={(e) => setModalEndDate(e.target.value)}
                      className="text-slate-800 font-medium bg-transparent focus:outline-none cursor-pointer"
                    />
                  </div>
                  {(modalStartDate || modalEndDate) && (
                    <button
                      type="button"
                      onClick={() => {
                        setModalStartDate('');
                        setModalEndDate('');
                      }}
                      className="text-blue-600 underline font-medium cursor-pointer"
                    >
                      清空
                    </button>
                  )}
                  <span className="text-[10px] text-gray-400 ml-auto">
                    *仅统计已落地且满足起止时间的项目
                  </span>
                </div>
              )}

              <div className="h-64 sales-bar-wrapper">
                <style>{`
                  .sales-bar-wrapper .recharts-xAxis .recharts-cartesian-axis-tick-value {
                    font-size: 10px;
                    fill: #64748b;
                  }
                  .sales-bar-wrapper .recharts-yAxis .recharts-cartesian-axis-tick-value {
                    font-size: 11px;
                    fill: #64748b;
                  }
                `}</style>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={salesBarData} margin={{ left: 10, bottom: 30, right: 10 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} interval={0} fontSize={10} />
                    <YAxis 
                      axisLine={false} 
                      tickLine={false} 
                      fontSize={11}
                      tickFormatter={(val) => val >= 10000 ? `￥${(val / 10000).toFixed(0)}万` : `￥${val}`}
                    />
                    <RechartsTooltip formatter={(value) => [`￥${Number(value).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}（元）`, '采购金额']} />
                    <Bar dataKey="采购金额" name="采购金额 (元)" fill="#10b981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

          </div>

          <div className="p-4 border-t border-gray-100 bg-slate-50 flex justify-end flex-shrink-0">
            <button
              onClick={() => setModalDepartment(null)}
              className="px-5 py-2 bg-slate-900 text-white rounded-lg text-xs font-medium hover:bg-slate-800 transition-colors shadow-sm"
            >
              关闭看板
            </button>
          </div>

        </div>
      </div>
    );
  };

  const renderList = () => {
    const isAllDeptsSelected = filterDepts.length === DEPARTMENTS.length;
    const isAllStagesSelected = filterStages.length === ALL_STAGES.length;
    const isAllTypesSelected = filterTypes.length === FILTER_TYPE_OPTIONS.length;
    const hasDateFilter = Boolean(filterStartDate || filterEndDate);
    const hasSearchKeyword = Boolean(searchKeyword.trim());
    const hasActiveFilter = !isAllDeptsSelected || !isAllStagesSelected || !isAllTypesSelected || hasDateFilter || hasSearchKeyword;

    const filteredProjects = projects.filter(p => {
      const projDepts = getProjectDepts(p);
      const deptMatch = filterDepts.length > 0 && projDepts.some(d => filterDepts.includes(d));
      const stageMatch = filterStages.includes(p.stage);
      const projTypeLabel = p.projectType && p.projectType.trim() !== '' ? p.projectType : '未选定类型';
      const typeMatch = filterTypes.includes(projTypeLabel);

      let startMatch = true;
      if (filterStartDate) {
        const rawLead = p.leadDate !== undefined ? p.leadDate : (p.stage !== STAGES.COMPLETED ? p.date : '');
        const projLeadDate = toDateInputValue(rawLead);
        startMatch = Boolean(projLeadDate && projLeadDate >= filterStartDate);
      }

      let endMatch = true;
      if (filterEndDate) {
        const rawCompleted = p.completedDate !== undefined ? p.completedDate : (p.stage === STAGES.COMPLETED ? p.date : '');
        const projCompletedDate = toDateInputValue(rawCompleted);
        if (projCompletedDate) {
          endMatch = projCompletedDate <= filterEndDate;
        } else {
          endMatch = true;
        }
      }

      let searchMatch = true;
      if (hasSearchKeyword) {
        const kw = searchKeyword.trim().toLowerCase();
        const nameStr = (p.name || '').toLowerCase();
        searchMatch = nameStr.includes(kw);
      }

      return deptMatch && stageMatch && typeMatch && startMatch && endMatch && searchMatch;
    });

    const STAGE_SORT_ORDER = {
      [STAGES.COMPLETED]: 1,       
      [STAGES.PENDING_INSTALL]: 2, 
      [STAGES.IN_PROGRESS]: 3,     
      [STAGES.EARLY_LEAD]: 4,      
      [STAGES.LOST]: 5             
    };

    const displayedProjects = isSortByStage
      ? [...filteredProjects].sort((a, b) => {
          const orderA = STAGE_SORT_ORDER[a.stage] || 99;
          const orderB = STAGE_SORT_ORDER[b.stage] || 99;
          return orderA - orderB;
        })
      : filteredProjects;

    const isAllSelected = displayedProjects.length > 0 && displayedProjects.every(p => selectedIds.includes(p.id));

    const toggleFilterItem = (currentList, setList, item) => {
      setList(prev => prev.includes(item) ? prev.filter(i => i !== item) : [...prev, item]);
    };

    const toggleFilterAll = (currentList, setList, allItems) => {
      if (currentList.length === allItems.length) {
        setList([]);
      } else {
        setList([...allItems]);
      }
    };

    const resetAllFilters = () => {
      setFilterDepts([...DEPARTMENTS]);
      setFilterStages([...ALL_STAGES]);
      setFilterTypes([...FILTER_TYPE_OPTIONS]);
      setFilterStartDate('');
      setFilterEndDate('');
      setSearchKeyword('');
      setSelectedStage(null);
    };

    return (
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="p-4 border-b border-gray-100 flex justify-between items-center bg-slate-50 flex-wrap gap-3">
          <div className="flex items-center gap-4">
            <button 
              onClick={() => changeView('dashboard')}
              className="p-2 hover:bg-gray-200 rounded-full transition-colors text-slate-600"
            >
              <ChevronLeft size={20} />
            </button>
            <div className="flex items-baseline gap-3">
              <h2 className="text-lg font-bold text-slate-900">
                {selectedStage && filterStages.length === 1 && filterStages[0] === selectedStage
                  ? `${selectedStage} 项目列表`
                  : '全部项目列表'}
              </h2>
              <button 
                onClick={() => setIsImportModalOpen(true)}
                className="text-xs text-gray-400 underline hover:text-gray-600 transition-colors"
                title="批量导入或增量更新项目数据"
              >
                导入
              </button>
              <button 
                onClick={() => exportProjectsToCSV(displayedProjects)}
                className="text-xs text-gray-400 underline hover:text-gray-600 transition-colors"
                title="按当前筛选结果导出 17 列标准 CSV（填完金额/日期后可直接增量导回）"
              >
                导出
              </button>
              <button 
                onClick={() => {
                  setIsSelectionMode(!isSelectionMode);
                  setSelectedIds([]);
                }}
                className={`text-xs underline transition-colors ${
                  isSelectionMode ? 'text-blue-600 font-medium' : 'text-gray-400 hover:text-gray-600'
                }`}
                title="批量选择并删除项目"
              >
                {isSelectionMode ? '退出管理' : '批量管理'}
              </button>
            </div>
          </div>
          
          <div className="flex items-center gap-2.5">
            {isSelectionMode && (
              <div className="flex items-center gap-3 mr-2 animate-in fade-in duration-200">
                <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer select-none">
                  <input 
                    type="checkbox" 
                    checked={isAllSelected}
                    onChange={() => handleSelectAll(displayedProjects)}
                    className="rounded border-gray-300 text-blue-600 focus:ring-blue-500 w-3.5 h-3.5 cursor-pointer"
                  />
                  全选
                </label>
                <button
                  onClick={handleBatchDelete}
                  disabled={selectedIds.length === 0}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-all ${
                    selectedIds.length > 0 
                      ? 'bg-red-50 text-red-600 border border-red-200 hover:bg-red-600 hover:text-white shadow-sm' 
                      : 'bg-gray-100 text-gray-400 cursor-not-allowed'
                  }`}
                >
                  <Trash2 size={14} />
                  删除已选 ({selectedIds.length})
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setIsFilterOpen(!isFilterOpen)}
              className={`px-3.5 py-2 rounded-md text-sm font-medium transition-all flex items-center gap-1.5 border ${
                isFilterOpen || hasActiveFilter
                  ? 'bg-blue-50 text-blue-600 border-blue-200 shadow-sm'
                  : 'bg-white text-slate-700 border-gray-200 hover:bg-slate-100'
              }`}
            >
              <Filter size={15} />
              <span>筛选</span>
              {hasActiveFilter && (
                <span className="w-2 h-2 rounded-full bg-blue-600"></span>
              )}
              <ChevronDown size={14} className={`transition-transform duration-200 ${isFilterOpen ? 'rotate-180' : ''}`} />
            </button>

            <button 
              onClick={() => {
                setFormData(initialFormState);
                changeView('form', selectedStage, null);
              }}
              className="px-4 py-2 bg-slate-900 text-white rounded-md text-sm font-medium hover:bg-slate-800 transition-colors flex items-center gap-2"
            >
              + 新建项目
            </button>
          </div>
        </div>

        {isFilterOpen && (
          <div className="p-5 bg-slate-50/70 border-b border-gray-100 space-y-4 animate-in fade-in duration-200">
            <div className="flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-4">
              <div className="flex items-center gap-2 w-28 flex-shrink-0 pt-1">
                <span className="text-xs font-bold text-slate-700">1. 所属部门：</span>
              </div>
              <div className="flex items-center flex-wrap gap-2 flex-1">
                <button
                  type="button"
                  onClick={() => toggleFilterAll(filterDepts, setFilterDepts, DEPARTMENTS)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-all flex items-center gap-1 cursor-pointer ${
                    isAllDeptsSelected
                      ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                      : 'bg-white text-slate-600 border-gray-200 hover:border-blue-300'
                  }`}
                >
                  {isAllDeptsSelected && <Check size={12} strokeWidth={3} />}
                  全选
                </button>
                <span className="h-4 w-px bg-gray-200 mx-0.5"></span>
                {DEPARTMENTS.map(dept => {
                  const active = filterDepts.includes(dept);
                  return (
                    <button
                      key={dept}
                      type="button"
                      onClick={() => toggleFilterItem(filterDepts, setFilterDepts, dept)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-all flex items-center gap-1.5 cursor-pointer ${
                        active
                          ? 'bg-blue-50 text-blue-700 border-blue-300 font-semibold'
                          : 'bg-white text-slate-500 border-gray-200 hover:bg-slate-100'
                      }`}
                    >
                      <div className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
                        active ? 'bg-blue-600 border-blue-600 text-white' : 'border-gray-300 bg-white'
                      }`}>
                        {active && <Check size={10} strokeWidth={3} />}
                      </div>
                      {dept}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-4 pt-3 border-t border-gray-200/60">
              <div className="flex items-center gap-2 w-28 flex-shrink-0 pt-1">
                <span className="text-xs font-bold text-slate-700">2. 项目阶段：</span>
              </div>
              <div className="flex items-center flex-wrap gap-2 flex-1">
                <button
                  type="button"
                  onClick={() => {
                    toggleFilterAll(filterStages, setFilterStages, ALL_STAGES);
                    setSelectedStage(null);
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-all flex items-center gap-1 cursor-pointer ${
                    isAllStagesSelected
                      ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                      : 'bg-white text-slate-600 border-gray-200 hover:border-blue-300'
                  }`}
                >
                  {isAllStagesSelected && <Check size={12} strokeWidth={3} />}
                  全选
                </button>
                <span className="h-4 w-px bg-gray-200 mx-0.5"></span>
                {ALL_STAGES.map(stage => {
                  const active = filterStages.includes(stage);
                  return (
                    <button
                      key={stage}
                      type="button"
                      onClick={() => {
                        toggleFilterItem(filterStages, setFilterStages, stage);
                        setSelectedStage(null);
                      }}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-all flex items-center gap-1.5 cursor-pointer ${
                        active
                          ? 'bg-blue-50 text-blue-700 border-blue-300 font-semibold'
                          : 'bg-white text-slate-500 border-gray-200 hover:bg-slate-100'
                      }`}
                    >
                      <div className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
                        active ? 'bg-blue-600 border-blue-600 text-white' : 'border-gray-300 bg-white'
                      }`}>
                        {active && <Check size={10} strokeWidth={3} />}
                      </div>
                      <span
                        className="w-2 h-2 rounded-full flex-shrink-0"
                        style={{ backgroundColor: STAGE_COLOR_MAP[stage] || THEME_COLORS.chartLead }}
                      ></span>
                      {stage}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-4 pt-3 border-t border-gray-200/60">
              <div className="flex items-center gap-2 w-28 flex-shrink-0 pt-1">
                <span className="text-xs font-bold text-slate-700">3. 屏幕类型：</span>
              </div>
              <div className="flex items-center flex-wrap gap-2 flex-1">
                <button
                  type="button"
                  onClick={() => toggleFilterAll(filterTypes, setFilterTypes, FILTER_TYPE_OPTIONS)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-all flex items-center gap-1 cursor-pointer ${
                    isAllTypesSelected
                      ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                      : 'bg-white text-slate-600 border-gray-200 hover:border-blue-300'
                  }`}
                >
                  {isAllTypesSelected && <Check size={12} strokeWidth={3} />}
                  全选
                </button>
                <span className="h-4 w-px bg-gray-200 mx-0.5"></span>
                {FILTER_TYPE_OPTIONS.map(type => {
                  const active = filterTypes.includes(type);
                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() => toggleFilterItem(filterTypes, setFilterTypes, type)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-all flex items-center gap-1.5 cursor-pointer ${
                        active
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-300 font-semibold'
                          : 'bg-white text-slate-500 border-gray-200 hover:bg-slate-100'
                      }`}
                    >
                      <div className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
                        active ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-gray-300 bg-white'
                      }`}>
                        {active && <Check size={10} strokeWidth={3} />}
                      </div>
                      {type}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 pt-3 border-t border-gray-200/60">
              <div className="flex items-center gap-2 w-28 flex-shrink-0">
                <span className="text-xs font-bold text-slate-700">4. 起始时间：</span>
              </div>
              <div className="flex items-center flex-wrap gap-3 flex-1">
                <div className="flex items-center gap-2 bg-white px-2.5 py-1 rounded-md border border-gray-200 shadow-sm">
                  <span className="text-xs text-slate-500 font-medium">起始日期 (线索获取)：</span>
                  <input
                    type="date"
                    value={filterStartDate}
                    onChange={(e) => setFilterStartDate(e.target.value)}
                    className="text-xs text-slate-800 font-medium bg-transparent focus:outline-none cursor-pointer"
                  />
                </div>
                <span className="text-xs text-slate-400 font-medium">至</span>
                <div className="flex items-center gap-2 bg-white px-2.5 py-1 rounded-md border border-gray-200 shadow-sm">
                  <span className="text-xs text-slate-500 font-medium">结束日期 (落地时间)：</span>
                  <input
                    type="date"
                    value={filterEndDate}
                    onChange={(e) => setFilterEndDate(e.target.value)}
                    className="text-xs text-slate-800 font-medium bg-transparent focus:outline-none cursor-pointer"
                  />
                </div>
                {hasDateFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilterStartDate('');
                      setFilterEndDate('');
                    }}
                    className="px-2.5 py-1 rounded-md text-xs font-medium text-blue-600 bg-blue-50 hover:bg-blue-100 border border-blue-200 transition-colors cursor-pointer"
                  >
                    清空日期
                  </button>
                )}
                <span className="text-[11px] text-gray-400">
                  * 暂未落地（未填落地时间）的项目，只要满足起始日期也会一并展示
                </span>
              </div>
            </div>

            <div className="flex justify-end items-center gap-3 pt-2 border-t border-gray-200/60">
              <button
                type="button"
                onClick={resetAllFilters}
                className="text-xs text-slate-500 hover:text-blue-600 flex items-center gap-1 font-medium transition-colors cursor-pointer"
              >
                <RotateCcw size={12} />
                重置全部筛选（恢复全选）
              </button>
              <button
                type="button"
                onClick={() => setIsFilterOpen(false)}
                className="px-3 py-1 bg-slate-900 text-white rounded text-xs font-medium hover:bg-slate-800 transition-colors cursor-pointer"
              >
                收起面板
              </button>
            </div>
          </div>
        )}

        <div className="px-4 py-2.5 bg-slate-50/40 border-b border-gray-100 flex items-center justify-between text-xs text-slate-600 flex-wrap gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="font-semibold text-slate-800">
              共找到 <span className="text-blue-600 font-bold text-sm mx-0.5">{displayedProjects.length}</span> 条
            </span>
            <span className="h-4 w-px bg-gray-300"></span>
            <div className="relative flex items-center">
              <Search size={14} className="absolute left-2.5 text-gray-400 pointer-events-none" />
              <input
                type="text"
                value={searchKeyword}
                onChange={(e) => setSearchKeyword(e.target.value)}
                placeholder="搜索项目名称..."
                className="pl-8 pr-3 py-1 bg-white border border-gray-200 hover:border-blue-300 focus:border-blue-500 rounded-md text-xs font-medium text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500 transition-all w-52 shadow-sm"
              />
              {searchKeyword && (
                <button
                  type="button"
                  onClick={() => setSearchKeyword('')}
                  className="absolute right-2 text-gray-400 hover:text-slate-600 text-sm font-bold"
                  title="清空搜索"
                >
                  &times;
                </button>
              )}
            </div>
            {hasActiveFilter && (
              <span className="text-gray-400">
                （总计 {projects.length} 条，已启用过滤）
              </span>
            )}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setIsSortByStage(!isSortByStage)}
              className={
                'px-2.5 py-1 rounded-md text-xs font-medium border transition-all flex items-center gap-1.5 cursor-pointer ' +
                (isSortByStage
                  ? 'bg-blue-50 text-blue-600 border-blue-200 shadow-sm font-semibold'
                  : 'bg-white text-slate-600 border-gray-200 hover:bg-slate-100')
              }
              title="点击按阶段颜色（绿→紫→蓝→黄→红）从上至下排序"
            >
              <ArrowUpDown size={12} />
              <span>按阶段排序</span>
              <span className="inline-flex items-center gap-0.5 ml-0.5">
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: THEME_COLORS.chartCompleted }}></span>
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: THEME_COLORS.chartPending }}></span>
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: THEME_COLORS.chartInProgress }}></span>
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: THEME_COLORS.chartLead }}></span>
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: THEME_COLORS.chartLost }}></span>
              </span>
            </button>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="text-blue-600 hover:text-blue-800 underline font-medium cursor-pointer"
              >
                显示全部项目
              </button>
            )}
          </div>
        </div>

        <div className="p-0">
          {displayedProjects.length === 0 ? (
            <div className="p-8 text-center text-gray-500">未找到符合当前搜索或筛选条件的项目</div>
          ) : (
            <div className="divide-y divide-gray-100">
              {displayedProjects.map(p => (
                <div 
                  key={p.id} 
                  onClick={() => {
                    if (isSelectionMode) toggleSelectProject(p.id);
                  }}
                  className={[
                    'p-4 hover:bg-slate-50 transition-colors flex items-center justify-between group',
                    isSelectionMode ? 'cursor-pointer select-none' : '',
                    selectedIds.includes(p.id) ? 'bg-blue-50/40' : '',
                    p.isSuspended ? 'bg-slate-50/70' : ''
                  ].filter(Boolean).join(' ')}
                >
                  <div className="flex items-start gap-4">
                    {isSelectionMode && (
                      <div className="mt-1 flex items-center" onClick={(e) => e.stopPropagation()}>
                        <input 
                          type="checkbox" 
                          checked={selectedIds.includes(p.id)}
                          onChange={() => toggleSelectProject(p.id)}
                          className="rounded border-gray-300 text-blue-600 focus:ring-blue-500 w-4 h-4 cursor-pointer"
                        />
                      </div>
                    )}
                    <div 
                      className={'w-3 h-3 mt-1.5 rounded-full flex-shrink-0 transition-opacity ' + (p.isSuspended ? 'opacity-40' : '')} 
                      style={{backgroundColor: STAGE_COLOR_MAP[p.stage] || THEME_COLORS.chartLead}}
                    ></div>
                    <div>
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <h4 className={'text-md font-bold transition-colors ' + (p.isSuspended ? 'text-slate-400' : 'text-slate-900')}>
                          {p.name}
                        </h4>
                        <div className="relative inline-flex items-center" onClick={(e) => e.stopPropagation()}>
                          <select
                            value={p.projectType || ''}
                            onChange={(e) => {
                              const newType = e.target.value;
                              setProjects(projects.map(proj =>
                                proj.id === p.id ? { ...proj, projectType: newType } : proj
                              ));
                              if (selectedProject && selectedProject.id === p.id) {
                                setSelectedProject(prev => ({ ...prev, projectType: newType }));
                              }
                            }}
                            className={'appearance-none pl-2 pr-5 py-0.5 rounded text-[11px] font-medium border cursor-pointer focus:outline-none focus:ring-1 transition-colors ' + (
                              p.projectType
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80 hover:bg-emerald-100/70 focus:ring-emerald-500'
                                : 'bg-slate-100 text-slate-400 border-slate-200/80 hover:bg-slate-200/60 focus:ring-slate-400'
                            )}
                            title="点击直接修改屏幕类型"
                          >
                            <option value="" className="bg-white text-slate-500">未选定类型</option>
                            {PROJECT_TYPES.map(type => (
                              <option key={type} value={type} className="bg-white text-slate-800">{type}</option>
                            ))}
                          </select>
                          <ChevronDown
                            size={11}
                            className={'pointer-events-none absolute right-1.5 ' + (
                              p.projectType ? 'text-emerald-600' : 'text-slate-400'
                            )}
                          />
                        </div>
                        {p.isSuspended && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200/80">
                            <PauseCircle size={11} />
                            已挂起 (长周期/搁置)
                          </span>
                        )}
                      </div>
                      <div className={'flex items-center flex-wrap gap-x-4 gap-y-1 text-xs ' + (p.isSuspended ? 'text-gray-400' : 'text-gray-500')}>
                        <span className="flex items-center gap-1"><MapPin size={12}/> {p.location || '未知地点'}</span>
                        {p.factory && <span className="flex items-center gap-1"><Building size={12}/> {p.factory}</span>}
                        <span className="flex items-center gap-1"><User size={12}/> {getProjectDepts(p).join('、')}</span>
                      </div>
                    </div>
                  </div>
                  {!isSelectionMode && (
                    <div className="opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-2">
                      <button 
                        onClick={(e) => toggleSuspendProject(p.id, e)}
                        className={'px-3 py-1.5 text-xs font-medium rounded border transition-colors flex items-center gap-1 ' + (
                          p.isSuspended
                            ? 'text-amber-700 bg-amber-50 border-amber-200 hover:bg-amber-100'
                            : 'text-slate-600 bg-white border-slate-200 hover:bg-amber-50 hover:text-amber-700 hover:border-amber-200'
                        )}
                        title={p.isSuspended ? '取消挂起，恢复正常推进' : '标记为长周期或搁置挂起项目'}
                      >
                        {p.isSuspended ? <PlayCircle size={13} /> : <PauseCircle size={13} />}
                        {p.isSuspended ? '取消挂起' : '挂起'}
                      </button>
                      <button 
                        onClick={() => openUpdateModal(p)}
                        className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded hover:bg-slate-50 transition-colors"
                      >
                        更新进展
                      </button>
                      <button 
                        onClick={() => changeView('detail', selectedStage, p)}
                        className="px-3 py-1.5 text-xs font-medium text-blue-600 bg-blue-50 rounded hover:bg-blue-100 transition-colors"
                      >
                        查看详情
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderDetail = () => {
    if (!selectedProject) return null;
    const p = selectedProject;

    return (
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="p-4 border-b border-gray-100 flex justify-between items-center bg-slate-50">
          <div className="flex items-center gap-4">
            <button 
              onClick={() => changeView('list', selectedStage)}
              className="p-2 hover:bg-gray-200 rounded-full transition-colors text-slate-600"
            >
              <ChevronLeft size={20} />
            </button>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-lg font-bold text-slate-900">项目详情：{p.name}</h2>
              {p.isSuspended && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                  <PauseCircle size={13} />
                  已挂起 (长周期/搁置)
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={(e) => toggleSuspendProject(p.id, e)}
              className={`px-3.5 py-1.5 rounded-md text-sm font-medium transition-colors border flex items-center gap-1.5 ${
                p.isSuspended
                  ? 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {p.isSuspended ? <PlayCircle size={15} /> : <PauseCircle size={15} />}
              {p.isSuspended ? '取消挂起' : '挂起项目'}
            </button>
            <button
              onClick={() => {
                const depts = getProjectDepts(p);
                setFormData({
                  ...p,
                  departments: depts,
                  department: depts.join('、'),
                  leadDate: toDateInputValue(p.leadDate || (p.stage !== STAGES.COMPLETED ? p.date : '')),
                  completedDate: toDateInputValue(p.completedDate || (p.stage === STAGES.COMPLETED ? p.date : ''))
                });
                changeView('form', selectedStage, p);
              }}
              className="px-4 py-1.5 rounded-md text-sm font-medium bg-slate-800 text-slate-200 hover:bg-slate-700 hover:text-white transition-colors border border-slate-700"
            >
              编辑项目
            </button>
            <span 
              className="px-3 py-1 rounded-full text-sm font-medium shadow-sm"
              style={{
                backgroundColor: STAGE_COLOR_MAP[p.stage] || THEME_COLORS.blue,
                color: p.stage === STAGES.EARLY_LEAD ? '#1e293b' : '#ffffff'
              }}
            >
              {p.stage}
            </span>
          </div>
        </div>

        <div className="p-6 grid grid-cols-1 md:grid-cols-3 gap-8">
          <div className="md:col-span-2 space-y-8">
            <section>
              <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider border-b border-gray-100 pb-2 mb-4">项目基本信息</h3>
              <div className="grid grid-cols-2 gap-y-6 gap-x-4">
                <div>
                  <p className="text-xs text-gray-500 mb-1">项目规模</p>
                  <p className="text-sm font-medium text-slate-800">{p.scale || '暂无数据'}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500 mb-1">系统规模</p>
                  <p className="text-sm font-medium text-slate-800">{p.sysScale || '暂无数据'}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500 mb-1">系统采购额</p>
                  <div className="inline-flex items-center gap-1.5">
                    <div className="relative flex items-center">
                      <span className="absolute left-2.5 text-sm font-bold text-slate-600 select-none pointer-events-none">￥</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="0.00"
                        value={p.purchaseAmount !== undefined ? p.purchaseAmount : ''}
                        onChange={(e) => {
                          const cleaned = sanitizeAmountInput(e.target.value);
                          const updated = { ...p, purchaseAmount: cleaned };
                          setProjects(projects.map(proj => proj.id === p.id ? updated : proj));
                          setSelectedProject(updated);
                        }}
                        onBlur={(e) => {
                          const formatted = formatAmountTwoDecimals(e.target.value);
                          const updated = { ...p, purchaseAmount: formatted };
                          setProjects(projects.map(proj => proj.id === p.id ? updated : proj));
                          setSelectedProject(updated);
                        }}
                        className="w-40 pl-7 pr-2.5 py-1 bg-slate-50 hover:bg-white focus:bg-white border border-gray-200 hover:border-blue-300 focus:border-blue-500 rounded-md text-sm font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 transition-all shadow-sm"
                      />
                    </div>
                    <span className="text-xs font-medium text-slate-500 flex-shrink-0">（元）</span>
                  </div>
                </div>
                <div>
                  <p className="text-xs text-gray-500 mb-1">干系人</p>
                  <p className="text-sm font-medium text-slate-800 flex items-center gap-1">
                    <User size={14} className="text-blue-500"/> {p.stakeholders || '未指派'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-gray-500 mb-1">线索获取时间</p>
                  {(() => {
                    const rawLead = p.leadDate !== undefined ? p.leadDate : (p.stage !== STAGES.COMPLETED ? p.date : '');
                    const inputVal = toDateInputValue(rawLead);
                    return (
                      <div className="flex items-center gap-2">
                        <div className="relative inline-flex items-center">
                          <Calendar size={14} className="text-blue-500 absolute left-2.5 pointer-events-none" />
                          <input
                            type="date"
                            value={inputVal}
                            onChange={(e) => {
                              const newDate = e.target.value;
                              const updated = { ...p, leadDate: newDate };
                              setProjects(projects.map(proj => proj.id === p.id ? updated : proj));
                              setSelectedProject(updated);
                            }}
                            className="pl-8 pr-2.5 py-1 bg-slate-50 hover:bg-white focus:bg-white border border-gray-200 hover:border-blue-300 focus:border-blue-500 rounded-md text-sm font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 transition-all cursor-pointer shadow-sm"
                          />
                        </div>
                        {inputVal && (
                          <span className="text-xs text-gray-400 hidden lg:inline">
                            ({formatToYMD(inputVal)})
                          </span>
                        )}
                      </div>
                    );
                  })()}
                </div>
                <div>
                  <p className="text-xs text-gray-500 mb-1 flex items-center gap-1">
                    <span>落地时间</span>
                    {p.stage === STAGES.COMPLETED ? (
                      <span className="text-red-500 font-bold" title="已落地阶段必填项">*</span>
                    ) : (
                      <span className="text-gray-400 font-normal">(选填)</span>
                    )}
                  </p>
                  {(() => {
                    const rawCompleted = p.completedDate !== undefined ? p.completedDate : (p.stage === STAGES.COMPLETED ? p.date : '');
                    const inputVal = toDateInputValue(rawCompleted);
                    const isRequiredEmpty = p.stage === STAGES.COMPLETED && !inputVal;
                    return (
                      <div className="flex items-center gap-2 flex-wrap">
                        <div className="relative inline-flex items-center">
                          <Calendar size={14} className={`${isRequiredEmpty ? 'text-red-500' : 'text-emerald-500'} absolute left-2.5 pointer-events-none`} />
                          <input
                            type="date"
                            required={p.stage === STAGES.COMPLETED}
                            value={inputVal}
                            onChange={(e) => {
                              const newDate = e.target.value;
                              if (p.stage === STAGES.COMPLETED && !newDate) return;
                              const updated = { ...p, completedDate: newDate };
                              setProjects(projects.map(proj => proj.id === p.id ? updated : proj));
                              setSelectedProject(updated);
                            }}
                            className={`pl-8 pr-2.5 py-1 border rounded-md text-sm font-medium focus:outline-none transition-all cursor-pointer shadow-sm ${
                              isRequiredEmpty
                                ? 'bg-red-50 border-red-300 text-red-700 focus:border-red-500 focus:ring-1 focus:ring-red-500'
                                : 'bg-slate-50 hover:bg-white focus:bg-white border-gray-200 hover:border-emerald-300 focus:border-emerald-500 text-slate-800 focus:ring-1 focus:ring-emerald-500'
                            }`}
                          />
                        </div>
                        {inputVal ? (
                          <span className="text-xs text-gray-400 hidden lg:inline">
                            ({formatToYMD(inputVal)})
                          </span>
                        ) : isRequiredEmpty ? (
                          <span className="text-xs text-red-500 font-medium">已落地项目必填</span>
                        ) : null}
                      </div>
                    );
                  })()}
                </div>
              </div>
            </section>

            <section>
              <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider border-b border-gray-100 pb-2 mb-4">背景与进度</h3>
              <div className="bg-slate-50 p-4 rounded-lg border border-slate-100 mb-4">
                <p className="text-sm text-slate-700 leading-relaxed"><span className="font-semibold mr-2">背景简介:</span> {p.background || '暂无描述'}</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-blue-50 p-4 rounded-lg border border-blue-100">
                  <p className="text-xs text-blue-600 font-bold mb-1 uppercase">当前阶段</p>
                  <select 
                    value={p.stage}
                    onChange={(e) => {
                      const newStage = e.target.value;
                      const existingCompleted = p.completedDate || (p.stage === STAGES.COMPLETED ? p.date : '');
                      if (newStage === STAGES.COMPLETED && !existingCompleted) {
                        setCompletedDatePrompt({
                          isOpen: true,
                          projectId: p.id,
                          dateValue: new Date().toISOString().split('T')[0]
                        });
                        return;
                      }
                      setProjects(projects.map(proj => 
                        proj.id === p.id ? { ...proj, stage: newStage } : proj
                      ));
                      setSelectedProject({ ...p, stage: newStage });
                    }}
                    className="w-full mt-1 bg-white border border-blue-200 text-sm font-medium text-slate-800 rounded-md py-1.5 px-2 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors shadow-sm cursor-pointer"
                  >
                    {Object.values(STAGES).map(stage => (
                      <option key={stage} value={stage}>{stage}</option>
                    ))}
                  </select>
                </div>

                <div className="bg-indigo-50/70 p-4 rounded-lg border border-indigo-100 relative">
                  <p className="text-xs text-indigo-600 font-bold mb-1 uppercase">所属部门 (可多选)</p>
                  <button
                    type="button"
                    onClick={() => setIsDetailDeptOpen(!isDetailDeptOpen)}
                    className="w-full mt-1 bg-white border border-indigo-200 text-sm font-medium text-slate-800 rounded-md py-1.5 px-2.5 flex items-center justify-between focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-colors shadow-sm cursor-pointer text-left"
                  >
                    <span className="truncate pr-2" title={getProjectDepts(p).join('、')}>
                      {getProjectDepts(p).join('、')}
                    </span>
                    <ChevronDown size={15} className={`text-indigo-500 flex-shrink-0 transition-transform duration-200 ${isDetailDeptOpen ? 'rotate-180' : ''}`} />
                  </button>

                  {isDetailDeptOpen && (
                    <>
                      <div className="fixed inset-0 z-20" onClick={() => setIsDetailDeptOpen(false)}></div>
                      <div className="absolute left-0 right-0 mt-1.5 bg-white border border-gray-200 rounded-lg shadow-xl z-30 max-h-60 overflow-y-auto p-1.5 space-y-0.5">
                        {DEPARTMENTS.map(dept => {
                          const currentDepts = getProjectDepts(p);
                          const isChecked = currentDepts.includes(dept);
                          return (
                            <div
                              key={dept}
                              onClick={() => {
                                let nextDepts;
                                if (isChecked) {
                                  if (currentDepts.length === 1) return; 
                                  nextDepts = currentDepts.filter(d => d !== dept);
                                } else {
                                  nextDepts = [...currentDepts, dept];
                                }
                                const updated = { ...p, departments: nextDepts, department: nextDepts.join('、') };
                                setProjects(projects.map(proj => proj.id === p.id ? updated : proj));
                                setSelectedProject(updated);
                              }}
                              className={`flex items-center gap-2.5 px-2.5 py-2 rounded-md text-xs cursor-pointer transition-colors select-none ${
                                isChecked ? 'bg-indigo-50 text-indigo-700 font-semibold' : 'text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <div className={`w-4 h-4 rounded flex items-center justify-center border transition-colors flex-shrink-0 ${
                                isChecked ? 'bg-indigo-600 border-indigo-600 text-white' : 'border-gray-300 bg-white'
                              }`}>
                                {isChecked && <Check size={12} strokeWidth={3} />}
                              </div>
                              <span className="truncate">{dept}</span>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>

                <div className="bg-emerald-50/70 p-4 rounded-lg border border-emerald-100">
                  <p className="text-xs text-emerald-600 font-bold mb-1 uppercase">类型</p>
                  <select 
                    value={p.projectType || ''}
                    onChange={(e) => {
                      const newType = e.target.value;
                      setProjects(projects.map(proj => 
                        proj.id === p.id ? { ...proj, projectType: newType } : proj
                      ));
                      setSelectedProject({ ...p, projectType: newType });
                    }}
                    className="w-full mt-1 bg-white border border-emerald-200 text-sm font-medium text-slate-800 rounded-md py-1.5 px-2 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors shadow-sm cursor-pointer"
                  >
                    <option value="">未选定类型</option>
                    {PROJECT_TYPES.map(type => (
                      <option key={type} value={type}>{type}</option>
                    ))}
                  </select>
                </div>

                <div className="bg-gray-50 p-4 rounded-lg border border-gray-200">
                  <p className="text-xs text-gray-500 font-bold mb-1 uppercase">所需协助</p>
                  <p className="text-sm text-slate-800 font-medium">{p.needs || '无'}</p>
                </div>
              </div>
            </section>

            <section>
              <div className="flex justify-between items-end border-b border-gray-100 pb-2 mb-4">
                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">进展历史</h3>
                <button 
                  onClick={() => openUpdateModal(p)}
                  className="text-xs text-blue-600 hover:text-blue-800 font-medium"
                >
                  + 添加进展
                </button>
              </div>
              <div className="space-y-4">
                {p.progressHistory && p.progressHistory.length > 0 ? (
                  [...p.progressHistory].reverse().map((item, index) => {
                    const originalIdx = p.progressHistory.length - 1 - index;
                    const itemKey = item.id !== undefined ? `id-${item.id}` : `idx-${originalIdx}`;
                    const isEditing = editingProgressKey === itemKey;

                    return (
                      <div key={item.id || index} className="flex gap-4 relative">
                        {index !== p.progressHistory.length - 1 && (
                          <div className="w-px bg-slate-200 absolute left-[15px] top-8 bottom-[-16px]"></div>
                        )}
                        <div className="w-8 h-8 rounded-full bg-blue-50 border-2 border-blue-100 flex items-center justify-center flex-shrink-0 z-10">
                          <Activity size={14} className="text-blue-500" />
                        </div>
                        <div className={`flex-1 bg-white border p-4 rounded-lg shadow-sm ${item.isHighlight ? 'border-amber-300 bg-amber-50/10' : 'border-slate-100'}`}>
                          <div className="mb-2 flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded">{item.date}</span>
                              {item.isHighlight && (
                                <span className="text-xs font-semibold text-amber-700 bg-amber-100 px-2 py-0.5 rounded">
                                  ★ 已高亮至大盘
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => toggleProgressHighlight(p.id, item.id)}
                                className={`text-xs px-2 py-0.5 rounded border transition-colors ${
                                  item.isHighlight
                                    ? 'text-amber-700 bg-amber-50 border-amber-200 hover:bg-amber-100'
                                    : 'text-gray-400 bg-white border-gray-200 hover:text-slate-600 hover:bg-slate-50'
                                }`}
                              >
                                {item.isHighlight ? '取消高亮' : '设为高亮'}
                              </button>
                              <button
                                type="button"
                                onClick={() => startEditProgress(item, originalIdx)}
                                className="text-xs px-2 py-0.5 rounded border border-gray-200 bg-white text-slate-500 hover:text-blue-600 hover:border-blue-200 hover:bg-blue-50/50 transition-colors flex items-center gap-1"
                                title="修改进展文字"
                              >
                                <Edit2 size={11} />
                                编辑
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteProgressItem(p.id, item, originalIdx)}
                                className="text-xs px-2 py-0.5 rounded border border-gray-200 bg-white text-slate-500 hover:text-red-600 hover:border-red-200 hover:bg-red-50/50 transition-colors flex items-center gap-1"
                                title="删除此条进展"
                              >
                                <Trash2 size={11} />
                                删除
                              </button>
                            </div>
                          </div>

                          {isEditing ? (
                            <div className="mt-2 space-y-2">
                              <textarea
                                rows={3}
                                value={editingProgressText}
                                onChange={(e) => setEditingProgressText(e.target.value)}
                                className="w-full p-2.5 bg-slate-50 border border-blue-300 rounded-md text-sm text-slate-900 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors leading-relaxed"
                                placeholder="输入进展文字..."
                                autoFocus
                              />
                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={cancelEditProgress}
                                  className="px-3 py-1 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded transition-colors"
                                >
                                  取消
                                </button>
                                <button
                                  type="button"
                                  onClick={() => saveEditProgress(p.id, item, originalIdx)}
                                  className="px-3 py-1 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded shadow-sm transition-colors"
                                >
                                  保存修改
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="pl-2">
                              <p className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">{item.text}</p>
                            </div>
                          )}

                          {item.image && (
                            <div className="pl-2 mt-3">
                              <img src={item.image} alt="Progress" className="max-w-sm w-full object-cover rounded-lg border border-slate-200 shadow-sm" />
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="bg-slate-50 border border-slate-100 rounded-lg p-6 text-center">
                    <p className="text-sm text-slate-500">暂无进展记录</p>
                  </div>
                )}
              </div>
            </section>
          </div>

          <div className="space-y-4">
            <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider border-b border-gray-100 pb-2">项目示意图</h3>
            {p.imageUrl ? (
              <img src={p.imageUrl} alt={p.name} className="w-full aspect-video object-cover rounded-lg border border-slate-200 shadow-sm" />
            ) : (
              <div className="w-full aspect-video bg-slate-100 rounded-lg border border-slate-200 flex flex-col items-center justify-center text-slate-400 overflow-hidden relative group">
                <div className="absolute inset-0 bg-gradient-to-tr from-slate-200/50 to-transparent"></div>
                <Monitor size={48} className="mb-2 opacity-20" />
                <span className="text-xs font-medium z-10">暂无示意图</span>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const handleFormChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleImageUpload = (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = async () => {
        const finalUrl = await uploadImageToServer(reader.result);
        setFormData(prev => ({ ...prev, imageUrl: finalUrl }));
      };
      reader.readAsDataURL(file);
    }
  };

  const handleFormSubmit = (e) => {
    e.preventDefault();
    const finalDepts = Array.isArray(formData.departments) && formData.departments.length > 0 
      ? formData.departments 
      : getProjectDepts(formData);
    const normalizedFormData = {
      ...formData,
      purchaseAmount: formatAmountTwoDecimals(formData.purchaseAmount),
      departments: finalDepts,
      department: finalDepts.join('、')
    };

    if (selectedProject) {
      const updatedProject = { ...normalizedFormData, id: selectedProject.id };
      setProjects(projects.map(p => p.id === selectedProject.id ? updatedProject : p));
      changeView('detail', selectedStage, updatedProject);
    } else {
      const newProject = {
        id: Date.now(),
        ...normalizedFormData
      };
      setProjects([newProject, ...projects]);
      changeView('list');
    }
  };

  const renderForm = () => {
    const inputClass = "w-full mt-1 p-2 bg-slate-50 border border-gray-200 rounded-md text-sm text-slate-900 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors";
    const labelClass = "text-xs font-semibold text-gray-500 tracking-wide";
    const currentFormDepts = Array.isArray(formData.departments) && formData.departments.length > 0 
      ? formData.departments 
      : getProjectDepts(formData);

    return (
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="p-4 border-b border-gray-100 flex justify-between items-center bg-slate-50">
          <div className="flex items-center gap-4">
            <button 
              type="button"
              onClick={() => selectedProject ? changeView('detail', selectedStage, selectedProject) : changeView('list')}
              className="p-2 hover:bg-gray-200 rounded-full transition-colors text-slate-600"
            >
              <ChevronLeft size={20} />
            </button>
            <h2 className="text-lg font-bold text-slate-900">
              {selectedProject ? '编辑项目信息' : '新建项目录入'}
            </h2>
          </div>
        </div>

        <form onSubmit={handleFormSubmit} className="p-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-4">
              <div>
                <label className={labelClass}>项目名称 <span className="text-red-500">*</span></label>
                <input required type="text" name="name" value={formData.name} onChange={handleFormChange} className={inputClass} placeholder="输入项目名称" />
              </div>
              <div>
                <label className={labelClass}>项目阶段 <span className="text-red-500">*</span></label>
                <select required name="stage" value={formData.stage} onChange={handleFormChange} className={inputClass}>
                  {Object.values(STAGES).map(stage => (
                    <option key={stage} value={stage}>{stage}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass}>类型</label>
                <select name="projectType" value={formData.projectType || ''} onChange={handleFormChange} className={inputClass}>
                  <option value="">未选定类型</option>
                  {PROJECT_TYPES.map(type => (
                    <option key={type} value={type}>{type}</option>
                  ))}
                </select>
              </div>
              <div className="relative">
                <label className={labelClass}>所属部门 (支持多选) <span className="text-red-500">*</span></label>
                <button
                  type="button"
                  onClick={() => setIsFormDeptOpen(!isFormDeptOpen)}
                  className={`${inputClass} flex items-center justify-between text-left cursor-pointer`}
                >
                  <span className="truncate pr-2">{currentFormDepts.join('、')}</span>
                  <ChevronDown size={16} className={`text-gray-400 flex-shrink-0 transition-transform ${isFormDeptOpen ? 'rotate-180' : ''}`} />
                </button>
                {isFormDeptOpen && (
                  <>
                    <div className="fixed inset-0 z-20" onClick={() => setIsFormDeptOpen(false)}></div>
                    <div className="absolute left-0 right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-xl z-30 max-h-60 overflow-y-auto p-1.5 space-y-0.5">
                      {DEPARTMENTS.map(dept => {
                        const isChecked = currentFormDepts.includes(dept);
                        return (
                          <div
                            key={dept}
                            onClick={() => {
                              let nextDepts;
                              if (isChecked) {
                                if (currentFormDepts.length === 1) return;
                                nextDepts = currentFormDepts.filter(d => d !== dept);
                              } else {
                                nextDepts = [...currentFormDepts, dept];
                              }
                              setFormData(prev => ({
                                ...prev,
                                departments: nextDepts,
                                department: nextDepts.join('、')
                              }));
                            }}
                            className={`flex items-center gap-2.5 px-2.5 py-2 rounded-md text-xs cursor-pointer transition-colors select-none ${
                              isChecked ? 'bg-blue-50 text-blue-700 font-semibold' : 'text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <div className={`w-4 h-4 rounded flex items-center justify-center border transition-colors flex-shrink-0 ${
                              isChecked ? 'bg-blue-600 border-blue-600 text-white' : 'border-gray-300 bg-white'
                            }`}>
                              {isChecked && <Check size={12} strokeWidth={3} />}
                            </div>
                            <span className="truncate">{dept}</span>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
              <div>
                <label className={labelClass}>合作供应商</label>
                <input type="text" name="factory" value={formData.factory} onChange={handleFormChange} className={inputClass} placeholder="如：合作厂商 A、集成商 B 等" />
              </div>
              <div>
                <label className={labelClass}>项目地点</label>
                <input type="text" name="location" value={formData.location} onChange={handleFormChange} className={inputClass} placeholder="如：杭州、新加坡等" />
              </div>
              <div>
                <label className={labelClass}>系统采购额</label>
                <div className="flex items-center gap-2 mt-1">
                  <div className="relative flex-1 flex items-center">
                    <span className="absolute left-3 text-sm font-bold text-slate-600 select-none pointer-events-none">￥</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      name="purchaseAmount"
                      placeholder="0.00"
                      value={formData.purchaseAmount || ''}
                      onChange={(e) => {
                        const cleaned = sanitizeAmountInput(e.target.value);
                        setFormData(prev => ({ ...prev, purchaseAmount: cleaned }));
                      }}
                      onBlur={(e) => {
                        const formatted = formatAmountTwoDecimals(e.target.value);
                        setFormData(prev => ({ ...prev, purchaseAmount: formatted }));
                      }}
                      className="w-full pl-7 pr-3 py-2 bg-slate-50 border border-gray-200 rounded-md text-sm text-slate-900 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
                    />
                  </div>
                  <span className="text-xs font-semibold text-gray-500 flex-shrink-0">（元）</span>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className={labelClass}>线索获取时间</label>
                  <input type="date" name="leadDate" value={formData.leadDate || ''} onChange={handleFormChange} className={inputClass} />
                </div>
                <div>
                  <label className={labelClass}>
                    落地时间 {formData.stage === STAGES.COMPLETED ? <span className="text-red-500">*</span> : <span className="text-gray-400 font-normal">(选填)</span>}
                  </label>
                  <input
                    type="date"
                    name="completedDate"
                    required={formData.stage === STAGES.COMPLETED}
                    value={formData.completedDate || ''}
                    onChange={handleFormChange}
                    className={`${inputClass} ${formData.stage === STAGES.COMPLETED && !formData.completedDate ? 'border-amber-300 bg-amber-50/30' : ''}`}
                  />
                </div>
              </div>
              <div>
                <label className={labelClass}>示意图 (本地上传)</label>
                <input 
                  type="file" 
                  accept="image/*" 
                  onChange={handleImageUpload} 
                  className="w-full mt-1 text-sm text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 transition-colors cursor-pointer"
                />
                {formData.imageUrl && (
                  <div className="mt-3">
                    <p className="text-xs text-gray-500 mb-1">图片预览:</p>
                    <img src={formData.imageUrl} alt="Preview" className="h-24 w-auto object-cover rounded-lg border border-slate-200 shadow-sm" />
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label className={labelClass}>干系人</label>
                <input type="text" name="stakeholders" value={formData.stakeholders} onChange={handleFormChange} className={inputClass} placeholder="如：周总、任总等" />
              </div>
              <div>
                <label className={labelClass}>项目规模</label>
                <input type="text" name="scale" value={formData.scale} onChange={handleFormChange} className={inputClass} placeholder="例如: 10M直径" />
              </div>
              <div>
                <label className={labelClass}>项目系统规模</label>
                <input type="text" name="sysScale" value={formData.sysScale} onChange={handleFormChange} className={inputClass} placeholder="所需服务器等信息" />
              </div>
              <div>
                <label className={labelClass}>媒体服务器状态</label>
                <input type="text" name="etStatus" value={formData.etStatus} onChange={handleFormChange} className={inputClass} placeholder="状态说明" />
              </div>
            </div>
            
            <div className="md:col-span-2 space-y-4 border-t border-gray-100 pt-6">
              <div>
                <label className={labelClass}>项目背景简介</label>
                <textarea name="background" value={formData.background} onChange={handleFormChange} rows={2} className={inputClass}></textarea>
              </div>
              <div>
                <label className={labelClass}>当前进度描述</label>
                <textarea name="progress" value={formData.progress} onChange={handleFormChange} rows={2} className={inputClass}></textarea>
              </div>
              <div>
                <label className={labelClass}>所需协助</label>
                <textarea name="needs" value={formData.needs} onChange={handleFormChange} rows={2} className={inputClass}></textarea>
              </div>
            </div>
          </div>

          <div className="mt-8 flex justify-end gap-3 pt-4 border-t border-gray-100">
            <button 
              type="button" 
              onClick={() => selectedProject ? changeView('detail', selectedStage, selectedProject) : changeView('list')}
              className="px-5 py-2 rounded-md text-sm font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors"
            >
              取消
            </button>
            <button 
              type="submit"
              className="px-5 py-2 rounded-md text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors"
            >
              提交保存
            </button>
          </div>
        </form>
      </div>
    );
  };

  const renderUpdateModal = () => {
    if (!isUpdateModalOpen) return null;

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
        <div className="bg-white rounded-xl shadow-xl border border-gray-100 w-full max-w-lg overflow-hidden animate-in fade-in zoom-in duration-200">
          <div className="p-4 border-b border-gray-100 bg-slate-50 flex justify-between items-center">
            <h3 className="text-lg font-bold text-slate-900">更新项目进展</h3>
            <button onClick={closeUpdateModal} className="text-slate-400 hover:text-slate-700 transition-colors">
              &times;
            </button>
          </div>
          
          <form onSubmit={submitUpdate} className="p-6 space-y-5">
            <div className="bg-slate-50 p-3 rounded-md border border-slate-100 mb-4">
              <span className="text-xs text-slate-500 block mb-1">当前项目</span>
              <span className="text-sm font-semibold text-slate-900">{updateTargetProject?.name}</span>
            </div>

            <div>
              <label className="text-xs font-semibold text-gray-500 tracking-wide block mb-1">日期 <span className="text-red-500">*</span></label>
              <input 
                required 
                type="date" 
                name="date" 
                value={updateFormData.date} 
                onChange={handleUpdateFormChange} 
                className="w-full p-2 bg-slate-50 border border-gray-200 rounded-md text-sm text-slate-900 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-gray-500 tracking-wide block mb-1">最新进展 <span className="text-red-500">*</span></label>
              <textarea 
                required 
                name="text" 
                value={updateFormData.text} 
                onChange={handleUpdateFormChange} 
                rows={4} 
                className="w-full p-2 bg-slate-50 border border-gray-200 rounded-md text-sm text-slate-900 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
                placeholder="填写进展详情..."
              ></textarea>
            </div>

            <div>
              <label className="text-xs font-semibold text-gray-500 tracking-wide block mb-1">上传图片 (可选)</label>
              <input 
                type="file" 
                accept="image/*" 
                onChange={handleUpdateImageUpload} 
                className="w-full text-sm text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 transition-colors cursor-pointer"
              />
              {updateFormData.image && (
                <div className="mt-3">
                  <img src={updateFormData.image} alt="Preview" className="h-24 w-auto object-cover rounded-md border border-slate-200 shadow-sm" />
                </div>
              )}
            </div>

            <div className="pt-1">
              <label className="flex items-center justify-between p-3 rounded-lg border border-amber-200 bg-amber-50/60 cursor-pointer hover:bg-amber-50 transition-colors select-none">
                <div>
                  <span className="text-sm font-semibold text-slate-800 block">是否高亮</span>
                  <span className="text-xs text-slate-500">勾选后，该条进展将同步展示在大盘总览「近期关键进展」卡片中</span>
                </div>
                <input
                  type="checkbox"
                  name="isHighlight"
                  checked={Boolean(updateFormData.isHighlight)}
                  onChange={handleUpdateFormChange}
                  className="w-4 h-4 rounded border-amber-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                />
              </label>
            </div>

            <div className="mt-6 flex justify-end gap-3 pt-4 border-t border-gray-100">
              <button 
                type="button" 
                onClick={closeUpdateModal}
                className="px-5 py-2 rounded-md text-sm font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors"
              >
                取消
              </button>
              <button 
                type="submit"
                className="px-5 py-2 rounded-md text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 shadow-sm transition-colors"
              >
                保存并提交
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  };

  const renderTodoModal = () => {
    if (!isTodoModalOpen) return null;

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
        <div className="bg-white rounded-xl shadow-xl border border-gray-100 w-full max-w-lg overflow-hidden animate-in fade-in zoom-in duration-200">
          <div className="p-4 border-b border-gray-100 bg-slate-50 flex justify-between items-center">
            <h3 className="text-lg font-bold text-slate-900">新建待办事项</h3>
            <button onClick={closeTodoModal} className="text-slate-400 hover:text-slate-700 transition-colors">
              &times;
            </button>
          </div>
          
          <form onSubmit={submitTodo} className="p-6 space-y-5">
            <div className="relative">
              <label className="text-xs font-semibold text-gray-500 tracking-wide block mb-1">关联项目 (可多选) <span className="text-red-500">*</span></label>
              <button
                type="button"
                onClick={() => setIsTodoProjDropdownOpen(!isTodoProjDropdownOpen)}
                className="w-full p-2.5 bg-slate-50 border border-gray-200 rounded-md text-sm text-slate-800 focus:outline-none focus:border-blue-500 transition-colors flex items-center justify-between text-left"
              >
                <span className="truncate pr-2 text-slate-600">
                  {todoFormData.projectIds.length > 0 
                    ? `已选择 ${todoFormData.projectIds.length} 个项目` 
                    : '未关联项目（通用待办）'}
                </span>
                <ChevronDown size={16} className={`text-gray-400 transition-transform ${isTodoProjDropdownOpen ? 'rotate-180' : ''}`} />
              </button>

              {isTodoProjDropdownOpen && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setIsTodoProjDropdownOpen(false)}></div>
                  <div className="absolute left-0 right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-xl z-30 max-h-60 overflow-y-auto p-1.5 space-y-0.5">
                    {projects.map(proj => {
                      const isChecked = todoFormData.projectIds.includes(proj.id);
                      return (
                        <div
                          key={proj.id}
                          onClick={() => toggleTodoProjectSelect(proj.id)}
                          className={`flex items-center gap-2.5 px-2.5 py-2 rounded-md text-xs cursor-pointer transition-colors select-none ${
                            isChecked ? 'bg-blue-50 text-blue-700 font-semibold' : 'text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <div className={`w-4 h-4 rounded flex items-center justify-center border transition-colors flex-shrink-0 ${
                            isChecked ? 'bg-blue-600 border-blue-600 text-white' : 'border-gray-300 bg-white'
                          }`}>
                            {isChecked && <Check size={12} strokeWidth={3} />}
                          </div>
                          <span 
                            className="w-2.5 h-2.5 rounded-full flex-shrink-0" 
                            style={{backgroundColor: STAGE_COLOR_MAP[proj.stage] || THEME_COLORS.chartLead}}
                          ></span>
                          <span className="truncate">{proj.name}</span>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            <div>
              <label className="text-xs font-semibold text-gray-500 tracking-wide block mb-1">待办详情 <span className="text-red-500">*</span></label>
              <textarea 
                required 
                value={todoFormData.text}
                onChange={(e) => setTodoFormData({...todoFormData, text: e.target.value})}
                rows={3} 
                className="w-full p-2.5 bg-slate-50 border border-gray-200 rounded-md text-sm text-slate-900 focus:outline-none focus:border-blue-500 transition-colors leading-relaxed"
                placeholder="填写待办具体内容..."
              ></textarea>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-semibold text-gray-500 tracking-wide block mb-1">责任人</label>
                <div className="relative">
                  <User size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input 
                    type="text" 
                    value={todoFormData.assignee}
                    onChange={(e) => setTodoFormData({...todoFormData, assignee: e.target.value})}
                    className="w-full py-2.5 pl-8 pr-2.5 bg-slate-50 border border-gray-200 rounded-md text-sm text-slate-900 focus:outline-none focus:border-blue-500 transition-colors"
                    placeholder="输入跟进人姓名"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-500 tracking-wide block mb-1">截止时间</label>
                <input 
                  type="date" 
                  value={todoFormData.dueDate}
                  onChange={(e) => setTodoFormData({...todoFormData, dueDate: e.target.value})}
                  className="w-full p-2.5 bg-slate-50 border border-gray-200 rounded-md text-sm text-slate-900 focus:outline-none focus:border-blue-500 transition-colors"
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-3 pt-4 border-t border-gray-100">
              <button 
                type="button" 
                onClick={closeTodoModal}
                className="px-5 py-2 rounded-md text-sm font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors"
              >
                取消
              </button>
              <button 
                type="submit"
                className="px-5 py-2 rounded-md text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 shadow-sm transition-colors flex items-center gap-1.5"
              >
                <Plus size={15} /> 创建待办
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  };

  const renderImportModal = () => {
    if (!isImportModalOpen) return null;

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
        <div className="bg-white rounded-xl shadow-xl border border-gray-100 w-full max-w-md overflow-hidden animate-in fade-in zoom-in duration-200">
          <div className="p-4 border-b border-gray-100 bg-slate-50 flex justify-between items-center">
            <h3 className="text-lg font-bold text-slate-900">导入项目数据</h3>
            <button onClick={() => setIsImportModalOpen(false)} className="text-slate-400 hover:text-slate-700 transition-colors">
              &times;
            </button>
          </div>
          
          <div className="p-6 space-y-6">
            <div className="flex flex-col gap-4">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
                <div className="text-xs font-semibold text-slate-700">导入模式</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setImportMode('upsert')}
                    className={`px-3 py-2 rounded-md text-xs font-medium border transition-all text-left ${
                      importMode === 'upsert'
                        ? 'bg-blue-50 border-blue-400 text-blue-700 shadow-sm'
                        : 'bg-white border-gray-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <div>增量更新（推荐）</div>
                    <div className="text-[10px] opacity-75 mt-0.5 font-normal">同名更新非空列，新名新增</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportMode('append')}
                    className={`px-3 py-2 rounded-md text-xs font-medium border transition-all text-left ${
                      importMode === 'append'
                        ? 'bg-blue-50 border-blue-400 text-blue-700 shadow-sm'
                        : 'bg-white border-gray-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <div>全部作为新项目</div>
                    <div className="text-[10px] opacity-75 mt-0.5 font-normal">不做同名去重，直接追加</div>
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  提示：可先点列表页「导出」下载现有数据，在 Excel 批量补填采购金额后，保持项目名称不变直接导回，原示意图与历史进展会自动保留。
                </p>
              </div>

              <button 
                onClick={downloadTemplate}
                className="w-full py-3 px-4 border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-2 shadow-sm"
              >
                <Download size={18} />
                下载 .csv 模板
              </button>
              
              <div className="relative py-2">
                <div className="absolute inset-0 flex items-center" aria-hidden="true">
                  <div className="w-full border-t border-gray-200"></div>
                </div>
                <div className="relative flex justify-center">
                  <span className="px-2 bg-white text-xs text-gray-400">或</span>
                </div>
              </div>

              <div className="relative border-2 border-dashed border-gray-300 rounded-lg p-8 hover:bg-slate-50 hover:border-blue-400 transition-colors cursor-pointer group">
                <input 
                  type="file" 
                  accept=".csv"
                  onChange={handleFileUpload}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                />
                <div className="text-center">
                  <Upload size={28} className="mx-auto text-gray-400 group-hover:text-blue-500 transition-colors mb-3" />
                  <span className="text-sm font-medium text-slate-700 block">点击此处选择 .csv 文件导入</span>
                  <span className="text-xs text-gray-500 mt-1 block">将按照模板字段自动提取信息并生成档案</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderDeleteConfirmModal = () => {
    if (!isDeleteConfirmOpen) return null;

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
        <div className="bg-white rounded-xl shadow-xl border border-gray-100 w-full max-w-sm overflow-hidden animate-in fade-in zoom-in duration-200">
          <div className="p-6 text-center">
            <div className="w-12 h-12 rounded-full bg-red-50 text-red-600 flex items-center justify-center mx-auto mb-4">
              <Trash2 size={24} />
            </div>
            <h3 className="text-lg font-bold text-slate-900 mb-2">确认批量删除</h3>
            <p className="text-sm text-gray-500 mb-6">
              确定要删除选中的 <span className="font-bold text-slate-800">{selectedIds.length}</span> 个项目吗？此操作无法撤销。
            </p>
            <div className="flex gap-3 justify-center">
              <button
                onClick={() => setIsDeleteConfirmOpen(false)}
                className="flex-1 py-2 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-sm font-medium transition-colors"
              >
                取消
              </button>
              <button
                onClick={confirmBatchDelete}
                className="flex-1 py-2 px-4 bg-red-600 hover:bg-red-700 text-white rounded-lg text-sm font-medium transition-colors shadow-sm"
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderCompletedDatePromptModal = () => {
    if (!completedDatePrompt.isOpen) return null;

    const handleConfirmCompletedDate = (e) => {
      e.preventDefault();
      if (!completedDatePrompt.dateValue) return;
      const targetId = completedDatePrompt.projectId;
      const newDate = completedDatePrompt.dateValue;

      setProjects(prev => prev.map(proj =>
        proj.id === targetId
          ? { ...proj, stage: STAGES.COMPLETED, completedDate: newDate }
          : proj
      ));
      if (selectedProject && selectedProject.id === targetId) {
        setSelectedProject(prev => ({
          ...prev,
          stage: STAGES.COMPLETED,
          completedDate: newDate
        }));
      }
      setCompletedDatePrompt({ isOpen: false, projectId: null, dateValue: '' });
    };

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
        <div className="bg-white rounded-xl shadow-xl border border-gray-100 w-full max-w-sm overflow-hidden animate-in fade-in zoom-in duration-200">
          <div className="p-4 border-b border-gray-100 bg-slate-50 flex justify-between items-center">
            <h3 className="text-base font-bold text-slate-900">填写落地时间（必填）</h3>
            <button
              type="button"
              onClick={() => setCompletedDatePrompt({ isOpen: false, projectId: null, dateValue: '' })}
              className="text-slate-400 hover:text-slate-700 transition-colors"
            >
              &times;
            </button>
          </div>
          <form onSubmit={handleConfirmCompletedDate} className="p-6 space-y-4">
            <p className="text-xs text-slate-600 leading-relaxed">
              该项目处于 <span className="font-bold text-emerald-600">「已落地」</span> 阶段，按照规定需强关联填写实际的 <span className="font-bold text-slate-800">落地时间（年月日）</span>：
            </p>
            <div>
              <label className="text-xs font-semibold text-gray-500 block mb-1">
                落地时间 <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                required
                value={completedDatePrompt.dateValue}
                onChange={(e) => setCompletedDatePrompt(prev => ({ ...prev, dateValue: e.target.value }))}
                className="w-full p-2.5 bg-slate-50 border border-gray-200 rounded-md text-sm text-slate-900 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              />
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setCompletedDatePrompt({ isOpen: false, projectId: null, dateValue: '' })}
                className="px-4 py-2 rounded-md text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-md text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 shadow-sm transition-colors"
              >
                确认并保存
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  };

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4 font-sans relative overflow-hidden">
        <div className="absolute top-[-10%] left-[-10%] w-96 h-96 bg-blue-400/20 rounded-full blur-3xl"></div>
        <div className="absolute bottom-[-10%] right-[-10%] w-96 h-96 bg-emerald-400/10 rounded-full blur-3xl"></div>
        
        <div className="bg-white/80 backdrop-blur-xl p-8 rounded-2xl shadow-xl border border-white/50 w-full max-w-sm animate-in fade-in zoom-in duration-500 z-10">
          <div className="text-center mb-8">
            {!logoImgError ? (
              <img 
                src="" 
                alt="NexusBoard" 
                className="h-10 w-auto mx-auto object-contain mb-6 drop-shadow-sm"
                onError={() => setLogoImgError(true)}
              />
            ) : (
              <svg viewBox="0 0 280 56" className="h-12 w-auto mx-auto overflow-visible mb-6 drop-shadow-sm" aria-label="NexusBoard">
                <defs>
                  <linearGradient id="novaBlueGradLogin" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stopColor="#008cd6" />
                    <stop offset="48%" stopColor="#0075c2" />
                    <stop offset="52%" stopColor="#00479d" />
                    <stop offset="100%" stopColor="#003882" />
                  </linearGradient>
                </defs>
                <path d="M 118 12 C 132 -4, 152 0, 146 28" fill="none" stroke="#7ec222" strokeWidth="3.5" strokeLinecap="round" />
                <text x="2" y="39" fill="url(#novaBlueGradLogin)" fontFamily="Arial Black, Impact, system-ui, sans-serif" fontWeight="900" fontStyle="italic" fontSize="35" letterSpacing="-1">NEXUS</text>
                <text x="146" y="39" fill="#595757" fontFamily="Arial Black, Impact, system-ui, sans-serif" fontWeight="900" fontStyle="italic" fontSize="35" letterSpacing="-1">BOARD</text>
                <path d="M 122 8 C 142 -8, 155 15, 138 42 C 124 58, 102 52, 106 37" fill="none" stroke="#7ec222" strokeWidth="4.5" strokeLinecap="round" />
              </svg>
            )}
            <h2 className="text-xl font-bold text-slate-800 tracking-tight">项目管理看板</h2>
            <p className="text-xs text-gray-500 mt-2 font-medium">请输入访问密码（本地演示密码：demo2026）</p>
          </div>
          
          <form onSubmit={handleLogin} className="space-y-5">
            <div>
              <input
                type="password"
                value={pwdInput}
                onChange={(e) => setPwdInput(e.target.value)}
                placeholder="在此输入密码..."
                className={`w-full px-4 py-3 bg-slate-50 border rounded-xl text-sm text-slate-900 font-medium placeholder-slate-400 focus:outline-none transition-all ${
                  pwdError ? 'border-red-300 focus:ring-4 focus:ring-red-100 bg-red-50/30' : 'border-gray-200 focus:border-blue-500 focus:ring-4 focus:ring-blue-100/50 hover:bg-white'
                }`}
                autoFocus
              />
              <div className={`overflow-hidden transition-all duration-300 ${pwdError ? 'max-h-6 mt-2' : 'max-h-0 mt-0'}`}>
                <p className="text-xs text-red-500 font-medium flex items-center gap-1">
                  <Activity size={12} /> 密码错误，请重新输入
                </p>
              </div>
            </div>
            
            <button 
              type="submit" 
              className="w-full py-3 bg-slate-900 hover:bg-blue-600 text-white rounded-xl text-sm font-medium shadow-md shadow-slate-200 transition-all active:scale-[0.98]"
            >
              验证并进入系统
            </button>
          </form>
          
          <div className="mt-8 text-center border-t border-slate-100 pt-4">
            <span className="text-[10px] text-slate-400 font-medium uppercase tracking-wider">Internal Use Only</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans overflow-x-hidden">
      <header className="bg-white border-b border-gray-200 sticky top-0 z-40 shadow-sm">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div 
            onClick={() => changeView('dashboard')}
            className="flex items-center gap-3 cursor-pointer select-none py-1 group"
            title="返回大盘总览"
          >
            {!logoImgError ? (
              <img 
                src="" 
                alt="NexusBoard" 
                className="h-9 w-auto object-contain"
                onError={() => setLogoImgError(true)}
              />
            ) : (
              <svg viewBox="0 0 280 56" className="h-10 w-auto overflow-visible" aria-label="NexusBoard">
                <defs>
                  <linearGradient id="novaBlueGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stopColor="#008cd6" />
                    <stop offset="48%" stopColor="#0075c2" />
                    <stop offset="52%" stopColor="#00479d" />
                    <stop offset="100%" stopColor="#003882" />
                  </linearGradient>
                </defs>
                <path 
                  d="M 118 12 C 132 -4, 152 0, 146 28" 
                  fill="none" 
                  stroke="#7ec222" 
                  strokeWidth="3.5" 
                  strokeLinecap="round"
                />
                <text 
                  x="2" 
                  y="39" 
                  fill="url(#novaBlueGrad)" 
                  fontFamily="Arial Black, Impact, system-ui, sans-serif" 
                  fontWeight="900" 
                  fontStyle="italic" 
                  fontSize="35" 
                  letterSpacing="-1"
                >
                  NEXUS
                </text>
                <text 
                  x="146" 
                  y="39" 
                  fill="#595757" 
                  fontFamily="Arial Black, Impact, system-ui, sans-serif" 
                  fontWeight="900" 
                  fontStyle="italic" 
                  fontSize="35" 
                  letterSpacing="-1"
                >
                  BOARD
                </text>
                <path 
                  d="M 122 8 C 142 -8, 155 15, 138 42 C 124 58, 102 52, 106 37" 
                  fill="none" 
                  stroke="#7ec222" 
                  strokeWidth="4.5" 
                  strokeLinecap="round"
                />
              </svg>
            )}
            <span className="h-4 w-px bg-slate-200 hidden sm:inline-block"></span>
            <span className="text-xs font-medium text-slate-400 tracking-wide group-hover:text-slate-600 transition-colors pt-1">
              @Xinlin Luo
            </span>
          </div>
          
          <nav className="flex items-center gap-1 bg-slate-100 p-1.5 rounded-lg border border-slate-200">
            <button 
              onClick={() => changeView('dashboard')}
              className={`px-5 py-1.5 rounded-md text-sm font-medium transition-all flex items-center gap-2 ${
                currentView === 'dashboard' 
                  ? 'bg-white text-blue-600 shadow-sm border border-gray-200/50' 
                  : 'text-slate-500 hover:text-slate-700 hover:bg-slate-200/50'
              }`}
            >
              <LayoutDashboard size={16} />
              大盘总览
            </button>
            <button 
              onClick={() => changeView('list', null)}
              className={`px-5 py-1.5 rounded-md text-sm font-medium transition-all flex items-center gap-2 ${
                currentView === 'list' && !selectedStage
                  ? 'bg-white text-blue-600 shadow-sm border border-gray-200/50' 
                  : 'text-slate-500 hover:text-slate-700 hover:bg-slate-200/50'
              }`}
            >
              <List size={16} />
              全部项目
            </button>
          </nav>
        </div>
      </header>

      <main className="flex-1 p-6 max-w-6xl mx-auto w-full relative">
        <div 
          className={`transition-all duration-300 ease-in-out transform origin-top
            ${isTransitioning ? 'opacity-0 scale-95 translate-y-4' : 'opacity-100 scale-100 translate-y-0'}
          `}
        >
          {displayView === 'dashboard' && renderDashboard()}
          {displayView === 'list' && renderList()}
          {displayView === 'detail' && renderDetail()}
          {displayView === 'form' && renderForm()}
        </div>
      </main>

      {importFeedback && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-slate-900 text-white text-xs font-medium px-4 py-2.5 rounded-xl shadow-lg border border-slate-700 flex items-center gap-2">
          <Check size={14} className="text-emerald-400" />
          <span>{importFeedback}</span>
        </div>
      )}
      {renderUpdateModal()}
      {renderTodoModal()}
      {renderImportModal()}
      {renderDeleteConfirmModal()}
      {renderCompletedDatePromptModal()}
      {syncConflict && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-amber-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-amber-600">
              <Activity size={20} />
              <h3 className="text-base font-bold text-slate-900">检测到多人同时修改冲突</h3>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              在你编辑期间，其他同事已更新了服务器上的{syncConflict.type === 'todos' ? '待办' : '项目'}数据。系统已自动拦截本次写入，避免覆盖他人改动。
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  const target = syncConflict;
                  setSyncConflict(null);
                  if (target.type === 'todos') {
                    persistTodosToServer(target.pendingData, true);
                  } else {
                    persistProjectsToServer(target.pendingData, true);
                  }
                }}
                className="px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 text-slate-600 hover:bg-slate-50"
              >
                仍以我当前修改覆盖
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = syncConflict;
                  setSyncConflict(null);
                  if (target.type === 'todos') {
                    await fetchTodosFromServer();
                  } else {
                    await fetchProjectsFromServer();
                  }
                }}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white shadow-sm"
              >
                拉取最新数据（推荐）
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}