import React, { useEffect, useState } from 'react';
import {
  AdminStats,
  GeneratedFileItem,
  ProjectSummary,
  UserProfile,
} from '../types/document';
import {
  apiAdminStats,
  apiAdminUpdateUser,
  apiAdminUsers,
  apiChangePassword,
  apiCreateProject,
  apiDeleteGeneratedFile,
  apiDeleteProject,
  apiDownloadGeneratedFile,
  apiListGeneratedFiles,
  apiListProjects,
} from '../api/client';
import { useAuth } from '../context/AuthContext';
import { FilePreviewModal } from './Modals/FilePreviewModal';
import {
  Download,
  Eye,
  FileArchive,
  FileCode,
  FileText,
  FolderOpen,
  LogOut,
  Plus,
  Search,
  Shield,
  Trash2,
  User as UserIcon,
  Check,
  Loader2,
  AlertCircle,
} from 'lucide-react';

interface CabinetViewProps {
  activeProjectId: string | null;
  onOpenProject: (projectId: string) => void;
  onNewProjectCreated: (projectId: string) => void;
  onProjectDeleted: (projectId: string) => void;
  onLogout: () => Promise<void> | void;
  onNotify: (msg: string, type?: 'success' | 'info' | 'error') => void;
}

export const CabinetView: React.FC<CabinetViewProps> = ({
  activeProjectId,
  onOpenProject,
  onNewProjectCreated,
  onProjectDeleted,
  onLogout,
  onNotify,
}) => {
  const { user, updateProfile } = useAuth();
  const [tab, setTab] = useState<'files' | 'projects' | 'profile' | 'admin'>('files');
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [files, setFiles] = useState<GeneratedFileItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [formatFilter, setFormatFilter] = useState<string>('');
  const [previewFile, setPreviewFile] = useState<GeneratedFileItem | null>(null);

  // Create project modal inline form
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newWorkType, setNewWorkType] = useState('КУРСОВАЯ РАБОТА');

  // Profile editing state
  const [profileName, setProfileName] = useState(user?.full_name || '');
  const [profileGroup, setProfileGroup] = useState(user?.student_group || '');
  const [profileInstitute, setProfileInstitute] = useState(user?.institute || '');
  const [profileFaculty, setProfileFaculty] = useState(user?.faculty || '');
  const [profileDept, setProfileDept] = useState(user?.department || '');
  const [savingProfile, setSavingProfile] = useState(false);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  // Admin state
  const [adminStats, setAdminStats] = useState<AdminStats | null>(null);
  const [adminUsers, setAdminUsers] = useState<UserProfile[]>([]);
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setProfileName(user.full_name);
      setProfileGroup(user.student_group || '');
      setProfileInstitute(user.institute || '');
      setProfileFaculty(user.faculty || '');
      setProfileDept(user.department || '');
    }
  }, [user]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      apiListProjects(debouncedSearch || undefined),
      apiListGeneratedFiles({
        file_format: formatFilter || undefined,
        search: debouncedSearch || undefined,
      }),
    ])
      .then(([projList, fileList]) => {
        if (!active) return;
        setProjects(projList);
        setFiles(fileList);
      })
      .catch((err: any) => {
        if (active) onNotify(err.message || 'Ошибка загрузки личного кабинета', 'error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [debouncedSearch, formatFilter, onNotify]);

  useEffect(() => {
    if (user?.role.code !== 'admin') return;
    let active = true;
    Promise.all([apiAdminStats(), apiAdminUsers()])
      .then(([st, us]) => {
        if (!active) return;
        setAdminStats(st);
        setAdminUsers(us);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user?.role.code]);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setCreating(true);
    try {
      const created = await apiCreateProject({
        title: newTitle.trim(),
        work_type: newWorkType,
      });
      setNewTitle('');
      onNotify('Новый проект создан по СТО СГАУ 02068410-004-2018', 'success');
      onNewProjectCreated(created.id);
    } catch (err: any) {
      onNotify(err.message || 'Не удалось создать проект', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteProject = async (proj: ProjectSummary) => {
    if (!confirm(`Удалить проект «${proj.title}» и все его загруженные изображения?`)) return;
    try {
      await apiDeleteProject(proj.id);
      setProjects((prev) => prev.filter((p) => p.id !== proj.id));
      onProjectDeleted(proj.id);
      onNotify('Проект удалён', 'info');
    } catch (err: any) {
      onNotify(err.message || 'Ошибка удаления проекта', 'error');
    }
  };

  const handleDeleteFile = async (file: GeneratedFileItem) => {
    if (!confirm(`Удалить готовый файл «${file.file_name}» из личного кабинета?`)) return;
    try {
      await apiDeleteGeneratedFile(file.id);
      setFiles((prev) => prev.filter((f) => f.id !== file.id));
      onNotify('Файл удалён с сервера', 'info');
    } catch (err: any) {
      onNotify(err.message || 'Ошибка удаления файла', 'error');
    }
  };

  const handleDownloadFile = async (file: GeneratedFileItem) => {
    try {
      await apiDownloadGeneratedFile(file.id, file.file_name);
      onNotify(`Файл ${file.file_name} скачан`, 'success');
    } catch (err: any) {
      onNotify(err.message || 'Ошибка скачивания', 'error');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await updateProfile({
        full_name: profileName,
        student_group: profileGroup,
        institute: profileInstitute,
        faculty: profileFaculty,
        department: profileDept,
      });
      onNotify('Данные профиля обновлены', 'success');
    } catch (err: any) {
      onNotify(err.message || 'Ошибка сохранения профиля', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      onNotify('Введите текущий пароль', 'error');
      return;
    }
    if (newPassword.length < 6) {
      onNotify('Новый пароль должен содержать минимум 6 символов', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      onNotify('Новый пароль и его повтор не совпадают', 'error');
      return;
    }

    setChangingPassword(true);
    try {
      await apiChangePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      await onLogout();
      onNotify('Пароль изменён. Войдите заново.', 'success');
    } catch (err: any) {
      onNotify(err.message || 'Не удалось изменить пароль', 'error');
    } finally {
      setChangingPassword(false);
    }
  };

  const handleAdminUpdateUser = async (
    target: UserProfile,
    patch: { is_active?: boolean; role_code?: string }
  ) => {
    if (!user || target.id === user.id) return;
    setUpdatingUserId(target.id);
    try {
      const updated = await apiAdminUpdateUser(target.id, patch);
      setAdminUsers((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      onNotify('Учётная запись обновлена', 'success');
    } catch (err: any) {
      onNotify(err.message || 'Не удалось обновить пользователя', 'error');
    } finally {
      setUpdatingUserId(null);
    }
  };

  const formatDate = (iso: string) =>
    new Date(iso).toLocaleString('ru-RU', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

  const formatBadge = (fmt: string) => {
    switch (fmt) {
      case 'docx':
        return 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800';
      case 'pdf':
        return 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800';
      case 'zip':
        return 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800';
      default:
        return 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-canvas">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {/* Top Student Identity Banner */}
        <div className="bg-surface border border-line rounded-2xl p-6 shadow-card flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-brand-600 text-white flex items-center justify-center font-bold text-lg shadow-sm">
              {user?.full_name?.charAt(0).toUpperCase() || 'С'}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-extrabold text-ink tracking-tight">{user?.full_name}</h2>
                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-subtle text-muted border border-line">
                  {user?.role.name}
                </span>
                {user?.student_group && (
                  <span className="text-[11px] font-mono font-semibold px-2.5 py-0.5 rounded-full bg-brand-50 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800">
                    гр. {user.student_group}
                  </span>
                )}
              </div>
              <p className="text-xs text-muted mt-1">
                {user?.email}
                {user?.department ? ` • ${user.department}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-4 px-4 py-2 bg-canvas rounded-xl border border-line text-xs">
              <div>
                <span className="text-muted">Проектов: </span>
                <strong className="text-ink">{projects.length}</strong>
              </div>
              <div className="h-3.5 w-px bg-line" />
              <div>
                <span className="text-muted">Готовых файлов: </span>
                <strong className="text-ink">{files.length}</strong>
              </div>
            </div>

            <button
              type="button"
              onClick={onLogout}
              className="px-3.5 py-2 bg-surface hover:bg-rose-50 dark:hover:bg-rose-950/60 text-ink hover:text-rose-700 dark:hover:text-rose-300 border border-line hover:border-rose-200 dark:hover:border-rose-800 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" /> Выйти
            </button>
          </div>
        </div>

        {/* Navigation Tabs & Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 bg-subtle p-1 rounded-xl border border-line w-fit">
            <button
              type="button"
              onClick={() => setTab('files')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                tab === 'files' ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'
              }`}
            >
              <FileText className="w-3.5 h-3.5 text-brand-600" /> Мои файлы ({files.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('projects')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                tab === 'projects' ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5 text-brand-600" /> Мои проекты ({projects.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('profile')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                tab === 'profile' ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'
              }`}
            >
              <UserIcon className="w-3.5 h-3.5 text-brand-600" /> Профиль
            </button>
            {user?.role.code === 'admin' && (
              <button
                type="button"
                onClick={() => setTab('admin')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                  tab === 'admin' ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'
                }`}
              >
                <Shield className="w-3.5 h-3.5 text-brand-600" /> Админ
              </button>
            )}
          </div>

          {(tab === 'files' || tab === 'projects') && (
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Поиск по названию..."
                  className="pl-8 pr-3 py-1.5 bg-surface border border-line rounded-xl text-xs text-ink focus:outline-none focus:ring-2 focus:ring-brand-500/30 w-52"
                />
              </div>
              {tab === 'files' && (
                <select
                  value={formatFilter}
                  onChange={(e) => setFormatFilter(e.target.value)}
                  className="px-3 py-1.5 bg-surface border border-line rounded-xl text-xs text-ink font-medium focus:outline-none"
                >
                  <option value="">Все форматы</option>
                  <option value="docx">DOCX</option>
                  <option value="pdf">PDF</option>
                  <option value="zip">ZIP (MD + рис.)</option>
                  <option value="md">Markdown</option>
                </select>
              )}
            </div>
          )}
        </div>

        {/* Tab 1: Generated Files */}
        {tab === 'files' && (
          <div className="bg-surface border border-line rounded-2xl shadow-card overflow-hidden">
            <div className="px-6 py-4 border-b border-line flex items-center justify-between bg-canvas/50">
              <div>
                <h3 className="text-sm font-bold text-ink">Архив готовых документов</h3>
                <p className="text-xs text-muted">
                  Все собранные файлы DOCX, PDF, ZIP и Markdown сохраняются здесь — их можно просматривать, скачивать и удалять
                </p>
              </div>
            </div>

            {loading ? (
              <div className="p-12 flex items-center justify-center text-muted gap-2">
                <Loader2 className="w-5 h-5 animate-spin text-brand-600" />
                <span className="text-xs">Загрузка файлов...</span>
              </div>
            ) : files.length === 0 ? (
              <div className="p-12 text-center space-y-2">
                <FileText className="w-10 h-10 text-muted/40 mx-auto" />
                <div className="text-sm font-semibold text-ink">Пока нет обработанных файлов</div>
                <p className="text-xs text-muted max-w-md mx-auto">
                  Откройте любой проект в редакторе и нажмите «Собрать DOCX» (или выберите формат в меню экспорта) — готовые DOCX и PDF сразу появятся здесь.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-line">
                {files.map((f) => (
                  <div
                    key={f.id}
                    className="px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-canvas/50 transition-colors"
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-subtle border border-line flex items-center justify-center shrink-0 text-brand-700">
                        {f.file_format === 'zip' ? (
                          <FileArchive className="w-5 h-5" />
                        ) : f.file_format === 'md' ? (
                          <FileCode className="w-5 h-5" />
                        ) : (
                          <FileText className="w-5 h-5" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-ink truncate">{f.file_name}</span>
                          <span
                            className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded-full border ${formatBadge(
                              f.file_format
                            )}`}
                          >
                            {f.file_format}
                          </span>
                          {f.has_pdf_preview && f.file_format === 'docx' && (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-semibold">
                              PDF готов к просмотру
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-muted mt-1 flex items-center gap-2 flex-wrap">
                          <span>Проект: {f.project_title_snapshot}</span>
                          <span>•</span>
                          <span>{(f.size_bytes / 1024).toFixed(1)} КБ</span>
                          <span>•</span>
                          <span>{formatDate(f.created_at)}</span>
                          {f.lint_errors_count > 0 && (
                            <>
                              <span>•</span>
                              <span className="text-amber-700 dark:text-amber-300 flex items-center gap-1">
                                <AlertCircle className="w-3 h-3" /> {f.lint_errors_count} ошиб. стандарта
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setPreviewFile(f)}
                        className="px-3 py-1.5 bg-surface hover:bg-subtle text-ink border border-line rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors"
                      >
                        <Eye className="w-3.5 h-3.5 text-brand-600" /> Посмотреть
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadFile(f)}
                        className="px-3 py-1.5 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" /> Скачать
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteFile(f)}
                        title="Удалить файл"
                        className="p-2 text-muted hover:text-rose-700 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/60 rounded-xl border border-transparent hover:border-rose-200 dark:hover:border-rose-800 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Projects */}
        {tab === 'projects' && (
          <div className="space-y-4">
            <form
              onSubmit={handleCreateProject}
              className="bg-surface border border-line rounded-2xl p-4 shadow-card flex flex-col sm:flex-row gap-3 items-stretch sm:items-center"
            >
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Название новой работы (например: Курсовой проект по базам данных)"
                className="flex-1 px-3.5 py-2 bg-canvas border border-line rounded-xl text-sm text-ink focus:outline-none focus:ring-2 focus:ring-brand-500/30"
              />
              <select
                value={newWorkType}
                onChange={(e) => setNewWorkType(e.target.value)}
                className="px-3 py-2 bg-canvas border border-line rounded-xl text-xs font-semibold text-ink"
              >
                <option value="КУРСОВАЯ РАБОТА">КУРСОВАЯ РАБОТА</option>
                <option value="КУРСОВОЙ ПРОЕКТ">КУРСОВОЙ ПРОЕКТ</option>
                <option value="ВЫПУСКНАЯ КВАЛИФИКАЦИОННАЯ РАБОТА">ВКР</option>
                <option value="ОТЧЕТ ПО ПРАКТИКЕ">ОТЧЕТ ПО ПРАКТИКЕ</option>
                <option value="РЕФЕРАТ">РЕФЕРАТ</option>
              </select>
              <button
                type="submit"
                disabled={creating || !newTitle.trim()}
                className="px-4 py-2 bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 transition-colors"
              >
                <Plus className="w-4 h-4" /> Создать проект
              </button>
            </form>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {projects.map((proj) => {
                const isActive = proj.id === activeProjectId;
                return (
                  <div
                    key={proj.id}
                    className={`bg-surface border rounded-2xl p-5 shadow-card flex flex-col justify-between gap-4 transition-all ${
                      isActive ? 'border-brand-600 ring-2 ring-brand-500/15' : 'border-line'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[10px] uppercase tracking-wider font-bold px-2 py-0.5 rounded bg-subtle text-muted border border-line">
                          {proj.work_type}
                        </span>
                        {isActive && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-brand-50 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800">
                            Открыт в редакторе
                          </span>
                        )}
                      </div>
                      <h4 className="text-sm font-bold text-ink mt-2.5 line-clamp-2">{proj.title}</h4>
                      <div className="text-xs text-muted mt-2 flex items-center gap-3">
                        <span>Ассетов: {proj.assets_count}</span>
                        <span>•</span>
                        <span>Файлов: {proj.files_count}</span>
                        <span>•</span>
                        <span>{formatDate(proj.updated_at)}</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-3 border-t border-line">
                      <button
                        type="button"
                        onClick={() => onOpenProject(proj.id)}
                        className="px-3.5 py-1.5 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-xs font-semibold transition-colors"
                      >
                        Открыть в редакторе
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteProject(proj)}
                        className="p-2 text-muted hover:text-rose-700 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/60 rounded-xl transition-colors"
                        title="Удалить проект"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Tab 3: Profile */}
        {tab === 'profile' && (
          <div className="max-w-2xl space-y-4">
          <form
            onSubmit={handleSaveProfile}
            className="bg-surface border border-line rounded-2xl p-6 shadow-card space-y-4"
          >
            <div>
              <h3 className="text-sm font-bold text-ink">Академический профиль студента</h3>
              <p className="text-xs text-muted mt-0.5">
                Эти данные автоматически подставляются на титульный лист СТО СГАУ при создании новых проектов
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-ink mb-1">ФИО</label>
                <input
                  type="text"
                  required
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="w-full px-3 py-2 bg-canvas border border-line rounded-xl text-sm text-ink"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-ink mb-1">Учебная группа</label>
                <input
                  type="text"
                  value={profileGroup}
                  onChange={(e) => setProfileGroup(e.target.value)}
                  className="w-full px-3 py-2 bg-canvas border border-line rounded-xl text-sm text-ink"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-ink mb-1">Институт</label>
                <input
                  type="text"
                  value={profileInstitute}
                  onChange={(e) => setProfileInstitute(e.target.value)}
                  className="w-full px-3 py-2 bg-canvas border border-line rounded-xl text-sm text-ink"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-ink mb-1">Факультет</label>
                <input
                  type="text"
                  value={profileFaculty}
                  onChange={(e) => setProfileFaculty(e.target.value)}
                  className="w-full px-3 py-2 bg-canvas border border-line rounded-xl text-sm text-ink"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink mb-1">Кафедра</label>
              <input
                type="text"
                value={profileDept}
                onChange={(e) => setProfileDept(e.target.value)}
                className="w-full px-3 py-2 bg-canvas border border-line rounded-xl text-sm text-ink"
              />
            </div>

            <button
              type="submit"
              disabled={savingProfile}
              className="px-5 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
            >
              {savingProfile ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Check className="w-4 h-4" />
              )}
              Сохранить профиль
            </button>
          </form>

          <form
            onSubmit={handleChangePassword}
            className="bg-surface border border-line rounded-2xl p-6 shadow-card space-y-4"
          >
            <div>
              <h3 className="text-sm font-bold text-ink">Смена пароля</h3>
              <p className="text-xs text-muted mt-0.5">
                Используйте не менее 6 символов. После смены пароля потребуется войти заново;
                остальные сессии также будут завершены.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink mb-1">Текущий пароль</label>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full px-3 py-2 bg-canvas border border-line rounded-xl text-sm text-ink"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-ink mb-1">Новый пароль</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2 bg-canvas border border-line rounded-xl text-sm text-ink"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-ink mb-1">Повторите новый пароль</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3 py-2 bg-canvas border border-line rounded-xl text-sm text-ink"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={changingPassword}
              className="px-5 py-2 bg-ink hover:bg-ink/90 text-canvas rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
            >
              {changingPassword ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Check className="w-4 h-4" />
              )}
              Изменить пароль
            </button>
          </form>
          </div>
        )}

        {/* Tab 4: Admin */}
        {tab === 'admin' && user?.role.code === 'admin' && (
          <div className="space-y-4">
            {adminStats && (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {[
                  { label: 'Пользователей', val: adminStats.users_count },
                  { label: 'Проектов', val: adminStats.projects_count },
                  { label: 'Собранных файлов', val: adminStats.generated_files_count },
                  {
                    label: 'Занято в хранилище',
                    val: `${(adminStats.total_storage_bytes / 1024).toFixed(1)} КБ`,
                  },
                ].map((card) => (
                  <div key={card.label} className="bg-surface border border-line rounded-2xl p-4 shadow-card">
                    <div className="text-xs text-muted">{card.label}</div>
                    <div className="text-xl font-extrabold text-ink mt-1">{card.val}</div>
                  </div>
                ))}
              </div>
            )}

            <div className="bg-surface border border-line rounded-2xl shadow-card overflow-hidden">
              <div className="px-6 py-4 border-b border-line bg-canvas/50 text-sm font-bold text-ink">
                Зарегистрированные аккаунты (RBAC)
              </div>
              <div className="divide-y divide-line">
                {adminUsers.map((u) => {
                  const isSelf = user?.id === u.id;
                  const isUpdating = updatingUserId === u.id;
                  return (
                    <div
                      key={u.id}
                      className="px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-ink flex items-center gap-2 flex-wrap">
                          <span className="truncate">{u.full_name}</span>
                          {isSelf && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-brand-50 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800">
                              это вы
                            </span>
                          )}
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                              u.is_active
                                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                            }`}
                          >
                            {u.is_active ? 'активен' : 'заблокирован'}
                          </span>
                        </div>
                        <div className="text-muted mt-0.5 truncate">
                          {u.email} {u.student_group ? `• гр. ${u.student_group}` : ''}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <select
                          value={u.role.code}
                          onChange={(e) =>
                            handleAdminUpdateUser(u, { role_code: e.target.value })
                          }
                          disabled={isSelf || isUpdating}
                          title={
                            isSelf
                              ? 'Нельзя изменять собственную учётную запись'
                              : 'Изменить роль пользователя'
                          }
                          className="px-2.5 py-1.5 bg-surface border border-line rounded-xl text-xs font-semibold text-ink disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <option value="student">student</option>
                          <option value="admin">admin</option>
                          {u.role.code !== 'student' && u.role.code !== 'admin' && (
                            <option value={u.role.code}>{u.role.code}</option>
                          )}
                        </select>

                        <button
                          type="button"
                          onClick={() => handleAdminUpdateUser(u, { is_active: !u.is_active })}
                          disabled={isSelf || isUpdating}
                          title={
                            isSelf
                              ? 'Нельзя изменять собственную учётную запись'
                              : u.is_active
                              ? 'Заблокировать пользователя'
                              : 'Разблокировать пользователя'
                          }
                          className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed ${
                            u.is_active
                              ? 'bg-surface text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/60'
                              : 'bg-surface text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/60'
                          }`}
                        >
                          {isUpdating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          {u.is_active ? 'Заблокировать' : 'Разблокировать'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      <FilePreviewModal file={previewFile} onClose={() => setPreviewFile(null)} />
    </div>
  );
};
