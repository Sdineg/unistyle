import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '4xl' | '5xl';
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'lg',
}) => {
  // The backdrop may only close the modal when the whole press-and-release
  // gesture happened on the backdrop itself. Otherwise finishing a text
  // selection outside the dialog (e.g. dragging from an input onto the
  // backdrop) would be treated as a backdrop click and drop the form state.
  const pressedOnBackdrop = useRef(false);
  const releasedOnBackdrop = useRef(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'hidden';
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'unset';
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) {
      pressedOnBackdrop.current = false;
      releasedOnBackdrop.current = false;
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const maxWidthClass = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    '2xl': 'max-w-2xl',
    '4xl': 'max-w-4xl',
    '5xl': 'max-w-5xl',
  }[maxWidth];

  // Capture phase is used on purpose: nested content (inputs, editors) may
  // stop propagation of pointer events, but the backdrop still needs to know
  // where the gesture actually started and ended.
  const handleBackdropPointerDownCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    pressedOnBackdrop.current = e.button === 0 && e.target === e.currentTarget;
    releasedOnBackdrop.current = false;
  };

  const handleBackdropPointerUpCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    releasedOnBackdrop.current = e.button === 0 && e.target === e.currentTarget;
  };

  const handleBackdropPointerCancel = () => {
    pressedOnBackdrop.current = false;
    releasedOnBackdrop.current = false;
  };

  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const clickedBackdrop = e.target === e.currentTarget;
    const gestureStartedAndEndedOnBackdrop =
      pressedOnBackdrop.current && releasedOnBackdrop.current;

    pressedOnBackdrop.current = false;
    releasedOnBackdrop.current = false;

    if (clickedBackdrop && gestureStartedAndEndedOnBackdrop) {
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/35 dark:bg-black/65 backdrop-blur-sm animate-fadeIn"
      onPointerDownCapture={handleBackdropPointerDownCapture}
      onPointerUpCapture={handleBackdropPointerUpCapture}
      onPointerCancel={handleBackdropPointerCancel}
      onClick={handleBackdropClick}
    >
      <div
        className={`relative w-full ${maxWidthClass} bg-surface border border-line rounded-2xl shadow-float overflow-hidden flex flex-col max-h-[90vh]`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between px-6 py-4 border-b border-line bg-canvas/60">
          <div>
            <h3 className="text-base font-bold text-ink tracking-tight">{title}</h3>
            {subtitle && <p className="text-xs text-muted mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-muted hover:text-ink hover:bg-subtle rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-4">{children}</div>
      </div>
    </div>
  );
};
