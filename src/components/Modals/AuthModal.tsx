import React, { useEffect, useState } from 'react';
import { Modal } from '../UI/Modal';
import { useAuth } from '../../context/AuthContext';
import { LogIn, UserPlus, Sparkles, AlertCircle } from 'lucide-react';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (mode: 'login' | 'register') => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ isOpen, onClose, onSuccess }) => {
  const { login, register } = useAuth();
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [studentGroup, setStudentGroup] = useState('');
  const [institute, setInstitute] = useState('Институт информатики и кибернетики');
  const [department, setDepartment] = useState('Кафедра программных систем');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setPassword('');
    setError(null);
  }, [isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (tab === 'login') {
        await login(email.trim(), password);
        onSuccess('login');
      } else {
        await register({
          email: email.trim(),
          password,
          full_name: fullName.trim(),
          student_group: studentGroup.trim() || undefined,
          institute: institute.trim() || undefined,
          department: department.trim() || undefined,
        });
        onSuccess('register');
      }
      onClose();
    } catch (err: any) {
      setError(err.message || 'Ошибка авторизации');
    } finally {
      setSubmitting(false);
    }
  };

  const fillDemoStudent = () => {
    setTab('login');
    setEmail('student@ssau.ru');
    setPassword('Student123!');
    setError(null);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Личный кабинет студента СниуДок"
      subtitle="Сохраняйте проекты, загружайте иллюстрации и управляйте готовыми DOCX/PDF-файлами"
      maxWidth="md"
    >
      <div className="space-y-4">
        <div className="flex bg-subtle p-1 rounded-xl border border-line">
          <button
            type="button"
            onClick={() => {
              setTab('login');
              setError(null);
            }}
            className={`flex-1 py-2 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-all ${
              tab === 'login' ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'
            }`}
          >
            <LogIn className="w-3.5 h-3.5" /> Вход
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('register');
              setError(null);
            }}
            className={`flex-1 py-2 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-all ${
              tab === 'register' ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5" /> Регистрация
          </button>
        </div>

        {tab === 'login' && (
          <div className="p-3 bg-brand-50 dark:bg-brand-950/50 border border-brand-200 dark:border-brand-800 rounded-xl flex items-center justify-between gap-3">
            <div className="text-xs text-brand-900 dark:text-brand-200">
              <div className="font-semibold flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5 text-brand-600 dark:text-brand-400" /> Тестовый аккаунт студента
              </div>
              <div className="text-[11px] text-brand-700 dark:text-brand-300 font-mono mt-0.5">
                student@ssau.ru / Student123!
              </div>
            </div>
            <button
              type="button"
              onClick={fillDemoStudent}
              className="px-2.5 py-1.5 bg-surface hover:bg-brand-100 dark:hover:bg-brand-950 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800 rounded-lg text-xs font-semibold shrink-0 transition-colors"
            >
              Подставить
            </button>
          </div>
        )}

        {error && (
          <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          {tab === 'register' && (
            <>
              <div>
                <label className="block text-xs font-semibold text-ink mb-1">ФИО полностью *</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Иванов Иван Иванович"
                  className="w-full px-3 py-2 bg-surface border border-line rounded-xl text-sm text-ink focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">Группа</label>
                  <input
                    type="text"
                    value={studentGroup}
                    onChange={(e) => setStudentGroup(e.target.value)}
                    placeholder="6401-010302D"
                    className="w-full px-3 py-2 bg-surface border border-line rounded-xl text-xs text-ink focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ink mb-1">Кафедра</label>
                  <input
                    type="text"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full px-3 py-2 bg-surface border border-line rounded-xl text-xs text-ink focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-ink mb-1">Институт / Факультет</label>
                <input
                  type="text"
                  value={institute}
                  onChange={(e) => setInstitute(e.target.value)}
                  className="w-full px-3 py-2 bg-surface border border-line rounded-xl text-xs text-ink focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-semibold text-ink mb-1">Email *</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="student@ssau.ru"
              className="w-full px-3 py-2 bg-surface border border-line rounded-xl text-sm text-ink focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-ink mb-1">Пароль *</label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Минимум 6 символов"
              className="w-full px-3 py-2 bg-surface border border-line rounded-xl text-sm text-ink focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-600"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white rounded-xl text-sm font-bold shadow-sm transition-all"
          >
            {submitting
              ? 'Выполняется...'
              : tab === 'login'
              ? 'Войти в личный кабинет'
              : 'Создать аккаунт'}
          </button>
        </form>
      </div>
    </Modal>
  );
};
