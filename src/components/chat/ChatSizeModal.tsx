import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Type, RotateCcw } from 'lucide-react';

export interface ChatSizeModalProps {
  isOpen: boolean;
  onClose: () => void;
  textScale: number;
  density: 'compact' | 'normal' | 'comfortable';
  onUpdateTextScale: (size: number) => void;
  onUpdateDensity: (density: 'compact' | 'normal' | 'comfortable') => void;
  onReset: () => void;
  onApplyScope?: (scope: 'all' | 'me') => void;
}

const SIZE_PRESETS: Array<{
  id: 'small' | 'normal' | 'medium' | 'large';
  label: string;
  size: number;
  density: 'compact' | 'normal' | 'comfortable';
}> = [
  { id: 'small', label: 'Small', size: 11, density: 'compact' },
  { id: 'normal', label: 'Normal', size: 13, density: 'normal' },
  { id: 'medium', label: 'Medium', size: 15, density: 'normal' },
  { id: 'large', label: 'Large', size: 17, density: 'comfortable' },
];

function densityForScale(size: number): 'compact' | 'normal' | 'comfortable' {
  if (size <= 12) return 'compact';
  if (size >= 16) return 'comfortable';
  return 'normal';
}

export const ChatSizeModal: React.FC<ChatSizeModalProps> = ({
  isOpen,
  onClose,
  textScale,
  density,
  onUpdateTextScale,
  onUpdateDensity,
  onReset,
  onApplyScope,
}) => {
  const [scope, setScope] = useState<'all' | 'me'>('me');
  if (!isOpen) return null;

  const applySize = (size: number, nextDensity?: 'compact' | 'normal' | 'comfortable') => {
    const clamped = Math.min(18, Math.max(10, size));
    onUpdateTextScale(clamped);
    onUpdateDensity(nextDensity ?? densityForScale(clamped));
  };

  const bubblePadding =
    density === 'compact'
      ? 'px-2.5 py-1.5'
      : density === 'comfortable'
      ? 'px-4 py-2.5'
      : 'px-3 py-2';

  const modal = (
    <div
      className="fixed inset-0 z-[120] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#14141B] border border-[#E5E5EB] dark:border-[#2A2A36] p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#E43136]/12 text-[#E43136] flex items-center justify-center">
              <Type className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#202020] dark:text-white leading-tight">
                Bubble Size
              </h3>
              <p className="text-[11px] text-[#8E8E98]">
                {textScale}px · {density === 'compact' ? 'Compact' : density === 'comfortable' ? 'Spacious' : 'Balanced'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-[#8E8E98] hover:text-[#202020] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live Preview */}
        <div className="p-3.5 rounded-2xl bg-[#F6F6F9] dark:bg-[#0B0B10] border border-[#E8E8EF] dark:border-[#22222C] space-y-2">
          <div className="flex justify-start">
            <div
              className={`rounded-2xl rounded-tl-xs bg-white dark:bg-[#1D1D27] text-[#202020] dark:text-white border border-[#E5E5EB] dark:border-[#2A2A36] shadow-2xs transition-all duration-150 ${bubblePadding}`}
            >
              <p style={{ fontSize: `${textScale}px`, lineHeight: 1.35 }}>
                Hey! How does this size feel?
              </p>
              <span
                style={{ fontSize: `${Math.max(9, textScale - 3)}px` }}
                className="text-[#8E8E98] block text-right mt-0.5"
              >
                10:45 AM
              </span>
            </div>
          </div>
          <div className="flex justify-end">
            <div
              className={`rounded-2xl rounded-tr-xs bg-[#E43136] text-white shadow-xs transition-all duration-150 ${bubblePadding}`}
            >
              <p style={{ fontSize: `${textScale}px`, lineHeight: 1.35 }}>
                Super clean & easy to read!
              </p>
              <span
                style={{ fontSize: `${Math.max(9, textScale - 3)}px` }}
                className="text-white/75 block text-right mt-0.5"
              >
                10:46 AM ✓✓
              </span>
            </div>
          </div>
        </div>

        {/* Quick Size Presets (auto-adjusts text + bubble padding together) */}
        <div className="grid grid-cols-4 gap-1.5">
          {SIZE_PRESETS.map((preset) => {
            const active =
              textScale === preset.size ||
              (preset.id === 'small' && textScale <= 11) ||
              (preset.id === 'normal' && (textScale === 12 || textScale === 13)) ||
              (preset.id === 'medium' && (textScale === 14 || textScale === 15)) ||
              (preset.id === 'large' && textScale >= 16);
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => applySize(preset.size, preset.density)}
                className={`py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  active
                    ? 'bg-[#E43136] text-white shadow-sm'
                    : 'bg-[#F3F3F6] dark:bg-[#1E1E28] text-[#4A4A55] dark:text-[#C5C5D0] hover:bg-black/10 dark:hover:bg-white/10'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* Single Smooth Slider */}
        <div className="flex items-center gap-2.5 px-1">
          <button
            type="button"
            onClick={() => applySize(textScale - 1)}
            className="w-7 h-7 rounded-full bg-[#F3F3F6] dark:bg-[#1E1E28] flex items-center justify-center text-[11px] font-bold text-[#202020] dark:text-white cursor-pointer hover:bg-black/10 dark:hover:bg-white/10"
            aria-label="Decrease size"
          >
            A-
          </button>
          <input
            type="range"
            min={10}
            max={18}
            step={1}
            value={textScale}
            onChange={(e) => applySize(Number(e.target.value))}
            className="flex-1 accent-[#E43136] cursor-pointer"
          />
          <button
            type="button"
            onClick={() => applySize(textScale + 1)}
            className="w-7 h-7 rounded-full bg-[#F3F3F6] dark:bg-[#1E1E28] flex items-center justify-center text-xs font-bold text-[#202020] dark:text-white cursor-pointer hover:bg-black/10 dark:hover:bg-white/10"
            aria-label="Increase size"
          >
            A+
          </button>
        </div>

        {/* Apply Scope */}
        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-xs font-medium text-[#6E6E77] dark:text-[#9E9EA8]">
            Apply to
          </span>
          <div className="inline-flex rounded-xl bg-[#F3F3F6] dark:bg-[#1E1E28] p-0.5">
            {(
              [
                { value: 'me', label: 'Me only' },
                { value: 'all', label: 'Everyone' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setScope(opt.value)}
                className={`rounded-lg px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  scope === opt.value
                    ? 'bg-white text-[#202020] shadow-xs dark:bg-[#2E2E3A] dark:text-white'
                    : 'text-[#6E6E77] dark:text-[#9E9EA8]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between pt-2 border-t border-[#EFEFF3] dark:border-[#242430]">
          <button
            type="button"
            onClick={onReset}
            className="flex items-center gap-1.5 text-xs text-[#8E8E98] hover:text-[#E43136] transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onApplyScope?.(scope);
              onClose();
            }}
            className="px-5 py-2 rounded-xl bg-[#E43136] hover:bg-[#D92D32] text-white text-xs font-semibold shadow-sm cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
};
