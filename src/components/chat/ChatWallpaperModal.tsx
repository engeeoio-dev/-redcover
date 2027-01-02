import React, { useEffect, useState } from 'react';
import { X, Check, Image as ImageIcon, Sparkles, Palette, Wallpaper, SunMedium } from 'lucide-react';
import { ChatBubbleColors, ChatWallpaperConfig } from '../../models/types';
import { compressImageFile } from '../../utils/mediaCompression';

interface ChatWallpaperModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentWallpaper: ChatWallpaperConfig;
  currentBubbleColors: ChatBubbleColors;
  onSelectTheme: (
    wallpaper: ChatWallpaperConfig,
    bubbleColors: ChatBubbleColors,
    scope: 'all' | 'me'
  ) => Promise<void> | void;
}

interface ThemeBundle {
  id: string;
  name: string;
  subtitle: string;
  wallpaper: ChatWallpaperConfig;
  outgoing: string;
  incoming: string;
  swatch: string;
}

const THEME_BUNDLES: ThemeBundle[] = [
  {
    id: 'berry_neon',
    name: 'Berry Neon',
    subtitle: 'Pink, violet & electric blue',
    wallpaper: { type: 'preset', value: 'pattern_berry_aurora' },
    outgoing: 'linear-gradient(135deg, #EC4899 0%, #8B5CF6 55%, #3B82F6 100%)',
    incoming: '',
    swatch: 'linear-gradient(135deg, #EC4899 0%, #8B5CF6 55%, #3B82F6 100%)',
  },
  {
    id: 'insta_sunset',
    name: 'Insta Sunset',
    subtitle: 'Warm coral & magenta',
    wallpaper: { type: 'preset', value: 'pattern_sunset_velvet' },
    outgoing: 'linear-gradient(135deg, #F97316 0%, #EC4899 50%, #8B5CF6 100%)',
    incoming: '',
    swatch: 'linear-gradient(135deg, #F97316 0%, #EC4899 50%, #8B5CF6 100%)',
  },
  {
    id: 'redcover_glow',
    name: 'Redcover Glow',
    subtitle: 'Signature crimson & gold',
    wallpaper: { type: 'preset', value: 'pattern_crimson_haze' },
    outgoing: 'linear-gradient(135deg, #FF3B5C 0%, #E43136 50%, #F59E0B 100%)',
    incoming: '',
    swatch: 'linear-gradient(135deg, #FF3B5C 0%, #E43136 50%, #F59E0B 100%)',
  },
  {
    id: 'aurora_blue',
    name: 'Aurora Sky',
    subtitle: 'Cyan & indigo glow',
    wallpaper: { type: 'preset', value: 'pattern_constellations' },
    outgoing: 'linear-gradient(135deg, #06B6D4 0%, #3B82F6 50%, #6366F1 100%)',
    incoming: '',
    swatch: 'linear-gradient(135deg, #06B6D4 0%, #3B82F6 50%, #6366F1 100%)',
  },
  {
    id: 'emerald_pulse',
    name: 'Emerald Pulse',
    subtitle: 'Fresh mint & deep teal',
    wallpaper: { type: 'solid', value: '#061A12' },
    outgoing: 'linear-gradient(135deg, #10B981 0%, #059669 50%, #0D9488 100%)',
    incoming: '',
    swatch: 'linear-gradient(135deg, #10B981 0%, #059669 50%, #0D9488 100%)',
  },
  {
    id: 'vintage_library',
    name: 'Vintage Library',
    subtitle: 'Warm parchment & crimson',
    wallpaper: { type: 'preset', value: 'pattern_parchment' },
    outgoing: '#E43136',
    incoming: '#FFFFFF',
    swatch: 'linear-gradient(135deg, #F5EEDB 0%, #E43136 100%)',
  },
];

const PRESET_SOLID_COLORS = [
  { label: 'Default', value: '#FAFAFB', darkValue: '#0E0E12', type: 'default' as const },
  { label: 'Midnight', value: '#0A0A10', darkValue: '#050507', type: 'solid' as const },
  { label: 'Deep Slate', value: '#0F172A', darkValue: '#0F172A', type: 'solid' as const },
  { label: 'Rose Velvet', value: '#1C0B0E', darkValue: '#1C0B0E', type: 'solid' as const },
  { label: 'Emerald Night', value: '#061A12', darkValue: '#061A12', type: 'solid' as const },
  { label: 'Sky Soft', value: '#F0F9FF', darkValue: '#081726', type: 'solid' as const },
  { label: 'Rose Soft', value: '#FFF1F2', darkValue: '#1C0B0E', type: 'solid' as const },
  { label: 'Amber Warm', value: '#FEF3C7', darkValue: '#1C150A', type: 'solid' as const },
];

const PRESET_PATTERNS = [
  {
    id: 'pattern_berry_aurora',
    label: 'Berry Aurora',
    darkLabel: true,
    preview: 'linear-gradient(135deg, #1E102E 0%, #131B3A 50%, #0E1F2E 100%)',
  },
  {
    id: 'pattern_sunset_velvet',
    label: 'Sunset Velvet',
    darkLabel: true,
    preview: 'linear-gradient(135deg, #2A121D 0%, #1D122B 55%, #0F172A 100%)',
  },
  {
    id: 'pattern_constellations',
    label: 'Constellations',
    darkLabel: true,
    preview: 'linear-gradient(135deg, #09090D 0%, #171722 100%)',
  },
  {
    id: 'pattern_crimson_haze',
    label: 'Redcover Crimson',
    darkLabel: false,
    preview: 'linear-gradient(135deg, rgba(228,49,54,0.18) 0%, rgba(139,92,246,0.14) 100%)',
  },
  {
    id: 'pattern_parchment',
    label: 'Vintage Parchment',
    darkLabel: false,
    preview: 'linear-gradient(135deg, #FBF8F1 0%, #F5EEDB 100%)',
  },
  {
    id: 'pattern_library',
    label: 'Old Library',
    darkLabel: false,
    preview: 'linear-gradient(135deg, rgba(228,49,54,0.08) 0%, rgba(32,32,32,0.05) 100%)',
  },
];

const OUTGOING_BUBBLE_COLORS = [
  { label: 'Berry Neon', value: 'linear-gradient(135deg, #EC4899 0%, #8B5CF6 55%, #3B82F6 100%)' },
  { label: 'Insta Sunset', value: 'linear-gradient(135deg, #F97316 0%, #EC4899 50%, #8B5CF6 100%)' },
  { label: 'Redcover Glow', value: 'linear-gradient(135deg, #FF3B5C 0%, #E43136 50%, #F59E0B 100%)' },
  { label: 'Aurora Blue', value: 'linear-gradient(135deg, #06B6D4 0%, #3B82F6 50%, #6366F1 100%)' },
  { label: 'Emerald Pulse', value: 'linear-gradient(135deg, #10B981 0%, #059669 50%, #0D9488 100%)' },
  { label: 'Redcover', value: '#E43136' },
  { label: 'Ocean', value: '#2563EB' },
  { label: 'Violet', value: '#6D28D9' },
  { label: 'Midnight', value: '#1F2937' },
];

const INCOMING_BUBBLE_COLORS = [
  { label: 'Default', value: '' },
  { label: 'Cloud', value: '#FFFFFF' },
  { label: 'Silver', value: '#F1F1F4' },
  { label: 'Sky', value: '#E0F2FE' },
  { label: 'Mint', value: '#DCFCE7' },
  { label: 'Blush', value: '#FCE7F3' },
];

function getWallpaperPreviewStyle(wallpaper: ChatWallpaperConfig): React.CSSProperties {
  if (wallpaper.type === 'default') return {};
  if (wallpaper.type === 'solid') return { backgroundColor: wallpaper.value };
  if (wallpaper.type === 'custom') {
    return {
      backgroundImage: `url(${wallpaper.value})`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    };
  }
  if (wallpaper.type === 'preset') {
    if (wallpaper.value === 'pattern_library') {
      return {
        backgroundColor: '#FAFAFB',
        backgroundImage: 'radial-gradient(rgba(228,49,54,0.15) 1px, transparent 1px)',
        backgroundSize: '20px 20px',
      };
    }
    if (wallpaper.value === 'pattern_parchment') {
      return { background: 'linear-gradient(135deg, #FBF8F1 0%, #F5EEDB 100%)' };
    }
    if (wallpaper.value === 'pattern_crimson_haze') {
      return {
        backgroundColor: '#120D14',
        backgroundImage: 'linear-gradient(135deg, rgba(228,49,54,0.22) 0%, rgba(139,92,246,0.14) 100%)',
      };
    }
    if (wallpaper.value === 'pattern_constellations') {
      return {
        backgroundColor: '#09090D',
        backgroundImage: 'radial-gradient(rgba(255,255,255,0.18) 1px, transparent 1px)',
        backgroundSize: '24px 24px',
      };
    }
    if (wallpaper.value === 'pattern_berry_aurora') {
      return { background: 'linear-gradient(135deg, #1E102E 0%, #131B3A 50%, #0E1F2E 100%)' };
    }
    if (wallpaper.value === 'pattern_sunset_velvet') {
      return { background: 'linear-gradient(135deg, #2A121D 0%, #1D122B 55%, #0F172A 100%)' };
    }
  }
  return {};
}

function getWallpaperBrightnessOverlay(brightness?: number): string | undefined {
  const b = typeof brightness === 'number' ? brightness : 100;
  if (b === 100) return undefined;
  if (b < 100) {
    const alpha = Math.min(0.8, Math.max(0, (100 - b) / 100));
    return `rgba(0, 0, 0, ${alpha.toFixed(2)})`;
  }
  const alpha = Math.min(0.45, Math.max(0, (b - 100) / 100));
  return `rgba(255, 255, 255, ${alpha.toFixed(2)})`;
}

export const ChatWallpaperModal: React.FC<ChatWallpaperModalProps> = ({
  isOpen,
  onClose,
  currentWallpaper,
  currentBubbleColors,
  onSelectTheme,
}) => {
  const [tab, setTab] = useState<'themes' | 'bubbles' | 'wallpaper'>('themes');
  const [selected, setSelected] = useState<ChatWallpaperConfig>(currentWallpaper);
  const [selectedBubbles, setSelectedBubbles] = useState<ChatBubbleColors>(currentBubbleColors);
  const [scope, setScope] = useState<'all' | 'me'>('all');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setSelected(currentWallpaper);
    setSelectedBubbles(currentBubbleColors);
    setSaveError('');
  }, [isOpen, currentWallpaper, currentBubbleColors]);

  if (!isOpen) return null;

  const accentBg =
    selectedBubbles.outgoing || 'linear-gradient(135deg, #EC4899 0%, #8B5CF6 55%, #3B82F6 100%)';

  const handleCustomUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    if (!rawFile) return;
    setSaveError('');
    const file = await compressImageFile(rawFile, {
      maxImageDimension: 1200,
      imageQuality: 0.78,
      minImageBytesToCompress: 60 * 1024,
    });
    if (file.size > 500 * 1024) {
      setSaveError('Shared wallpaper image must be under 500 KB after compression.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSelected({ type: 'custom', value: reader.result });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleApply = async () => {
    setSaving(true);
    setSaveError('');
    try {
      await onSelectTheme(selected, selectedBubbles, scope);
      onClose();
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : 'Could not sync this chat theme. Please try again.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md">
      <div className="w-full max-w-md bg-white dark:bg-[#121218] rounded-3xl shadow-2xl border border-white/15 overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#E5E5EB] dark:border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span
              className="flex h-7 w-7 items-center justify-center rounded-xl text-white shadow-sm"
              style={{ background: accentBg }}
            >
              <Sparkles className="w-4 h-4" />
            </span>
            <div>
              <h3 className="font-semibold text-sm text-[#202020] dark:text-white">
                Chat Theme & Wallpaper
              </h3>
              <p className="text-[10px] text-[#777780] dark:text-white/55">
                Wallpaper is shared · Bubbles are personal
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-[#6E6E77] hover:text-[#202020] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live Frosted Glass Chat Preview */}
        <div className="px-4 pt-4">
          <div
            style={getWallpaperPreviewStyle(selected)}
            className="relative overflow-hidden rounded-2xl border border-black/10 dark:border-white/15 bg-[#FAFAFB] dark:bg-[#0E0E12]"
          >
            {getWallpaperBrightnessOverlay(selected.brightness) && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{ backgroundColor: getWallpaperBrightnessOverlay(selected.brightness) }}
              />
            )}
            {/* Frosted mini header */}
            <div className="relative flex items-center justify-between px-3 py-2 backdrop-blur-xl bg-white/65 dark:bg-[#161620]/65 border-b border-white/25 dark:border-white/10">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 opacity-[0.15]"
                style={{ background: accentBg }}
              />
              <span className="relative text-[11px] font-semibold text-[#202020] dark:text-white">
                Live Preview
              </span>
              <span
                className="relative h-2.5 w-2.5 rounded-full"
                style={{ background: accentBg }}
              />
            </div>

            {/* Bubbles */}
            <div className="relative p-3 flex flex-col gap-2">
              <div
                style={selectedBubbles.incoming ? { background: selectedBubbles.incoming } : undefined}
                className="max-w-[75%] rounded-2xl rounded-tl-xs bg-white/90 dark:bg-[#1E1E28]/90 backdrop-blur-md px-3 py-1.5 text-xs text-[#202020] dark:text-white shadow-xs"
              >
                Ooh, this vibe looks amazing!
              </div>
              <div
                style={{ background: accentBg }}
                className="max-w-[75%] self-end rounded-2xl rounded-tr-xs px-3 py-1.5 text-xs text-white font-medium shadow-sm"
              >
                Instagram-style gradients ✨
              </div>
            </div>

            {/* Frosted mini composer */}
            <div className="relative flex items-center justify-between gap-2 px-3 py-1.5 backdrop-blur-xl bg-white/65 dark:bg-[#161620]/65 border-t border-white/25 dark:border-white/10">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 opacity-[0.15]"
                style={{ background: accentBg }}
              />
              <span className="relative text-[10px] text-[#777780] dark:text-white/50">
                Message...
              </span>
              <span
                className="relative h-4 w-4 rounded-full"
                style={{ background: accentBg }}
              />
            </div>
          </div>
        </div>

        {/* Clean 3-Tab Switcher */}
        <div className="px-4 pt-3">
          <div className="grid grid-cols-3 gap-1 rounded-2xl bg-[#F2F2F6] p-1 dark:bg-[#1B1B24]">
            {[
              { id: 'themes' as const, label: 'Themes', icon: Sparkles },
              { id: 'bubbles' as const, label: 'Bubbles', icon: Palette },
              { id: 'wallpaper' as const, label: 'Wallpaper', icon: Wallpaper },
            ].map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition-all cursor-pointer ${
                  tab === id
                    ? 'bg-white text-[#202020] shadow-xs dark:bg-[#2A2A36] dark:text-white'
                    : 'text-[#6E6E77] hover:text-[#202020] dark:text-white/60 dark:hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Tab Body */}
        <div className="p-4 overflow-y-auto space-y-5 flex-1">
          {tab === 'themes' && (
            <div className="grid grid-cols-2 gap-2.5">
              {THEME_BUNDLES.map((bundle) => {
                const isActive =
                  selected.type === bundle.wallpaper.type &&
                  selected.value === bundle.wallpaper.value &&
                  selectedBubbles.outgoing === bundle.outgoing;
                return (
                  <button
                    key={bundle.id}
                    type="button"
                    onClick={() => {
                      setSelected((prev) => ({
                        ...bundle.wallpaper,
                        brightness: prev.brightness ?? 100,
                      }));
                      setSelectedBubbles({
                        outgoing: bundle.outgoing,
                        incoming: bundle.incoming,
                      });
                    }}
                    className={`group relative flex flex-col justify-between rounded-2xl border p-3 text-left transition-all cursor-pointer ${
                      isActive
                        ? 'border-white/70 ring-2 ring-[#EC4899]/60 shadow-md'
                        : 'border-[#E5E5EB] dark:border-white/10 hover:scale-[1.02]'
                    }`}
                    style={getWallpaperPreviewStyle(bundle.wallpaper)}
                  >
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <span
                        className="h-7 w-7 rounded-full border-2 border-white/80 shadow"
                        style={{ background: bundle.swatch }}
                      />
                      {isActive && (
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white text-black shadow">
                          <Check className="h-3 w-3" />
                        </span>
                      )}
                    </div>
                    <div>
                      <p
                        className={`text-xs font-bold ${
                          bundle.id === 'vintage_library' ? 'text-[#202020]' : 'text-white'
                        }`}
                      >
                        {bundle.name}
                      </p>
                      <p
                        className={`text-[10px] truncate ${
                          bundle.id === 'vintage_library' ? 'text-[#555]' : 'text-white/70'
                        }`}
                      >
                        {bundle.subtitle}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {tab === 'bubbles' && (
            <div className="space-y-5">
              <section>
                <h4 className="text-[11px] font-semibold text-[#6E6E77] dark:text-white/60 uppercase tracking-wider mb-2.5">
                  Your message bubbles
                </h4>
                <div className="grid grid-cols-3 gap-2">
                  {OUTGOING_BUBBLE_COLORS.map((color) => {
                    const active = selectedBubbles.outgoing === color.value;
                    return (
                      <button
                        key={color.label}
                        type="button"
                        onClick={() =>
                          setSelectedBubbles((current) => ({ ...current, outgoing: color.value }))
                        }
                        className={`flex items-center gap-2 rounded-xl border p-2 text-left text-[11px] font-medium transition-all cursor-pointer ${
                          active
                            ? 'border-[#EC4899] ring-2 ring-[#EC4899]/25 bg-[#EC4899]/5'
                            : 'border-[#DDDDE3] dark:border-white/10 hover:border-white/30'
                        }`}
                      >
                        <span
                          className="h-5 w-5 shrink-0 rounded-full shadow-xs"
                          style={{ background: color.value }}
                        />
                        <span className="truncate">{color.label}</span>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section>
                <h4 className="text-[11px] font-semibold text-[#6E6E77] dark:text-white/60 uppercase tracking-wider mb-2.5">
                  Their message bubbles
                </h4>
                <div className="grid grid-cols-3 gap-2">
                  {INCOMING_BUBBLE_COLORS.map((color) => {
                    const active = selectedBubbles.incoming === color.value;
                    return (
                      <button
                        key={color.label}
                        type="button"
                        onClick={() =>
                          setSelectedBubbles((current) => ({ ...current, incoming: color.value }))
                        }
                        className={`flex items-center gap-2 rounded-xl border p-2 text-left text-[11px] font-medium transition-all cursor-pointer ${
                          active
                            ? 'border-[#EC4899] ring-2 ring-[#EC4899]/25 bg-[#EC4899]/5'
                            : 'border-[#DDDDE3] dark:border-white/10 hover:border-white/30'
                        }`}
                      >
                        <span
                          className="h-5 w-5 shrink-0 rounded-full border border-black/15"
                          style={{ background: color.value || '#2A2A35' }}
                        />
                        <span className="truncate">{color.label}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {tab === 'wallpaper' && (
            <div className="space-y-5">
              {/* Wallpaper Brightness Slider */}
              <div className="rounded-2xl border border-[#E5E5EB] dark:border-white/10 bg-[#F6F6FA] dark:bg-[#191922] p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#202020] dark:text-white">
                    <SunMedium className="h-3.5 w-3.5 text-[#EC4899]" />
                    Wallpaper Brightness
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelected((prev) => ({ ...prev, brightness: 100 }))}
                    className="font-mono text-[11px] font-semibold text-[#EC4899] hover:underline cursor-pointer"
                    title="Reset brightness to 100%"
                  >
                    {selected.brightness ?? 100}%
                  </button>
                </div>
                <input
                  type="range"
                  min={30}
                  max={130}
                  step={5}
                  value={selected.brightness ?? 100}
                  onChange={(e) =>
                    setSelected((prev) => ({ ...prev, brightness: Number(e.target.value) }))
                  }
                  className="w-full accent-[#EC4899] cursor-pointer"
                />
                <div className="flex justify-between text-[10px] text-[#777780] dark:text-white/45">
                  <span>Darker (30%)</span>
                  <span>Normal (100%)</span>
                  <span>Brighter (130%)</span>
                </div>
              </div>

              <div>
                <h4 className="text-[11px] font-semibold text-[#6E6E77] dark:text-white/60 uppercase tracking-wider mb-2.5">
                  Gradient & Pattern Backdrops
                </h4>
                <div className="grid grid-cols-2 gap-2.5">
                  {PRESET_PATTERNS.map((p) => {
                    const isSelected = selected.type === 'preset' && selected.value === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          setSelected((prev) => ({
                            type: 'preset',
                            value: p.id,
                            brightness: prev.brightness ?? 100,
                          }))
                        }
                        className={`h-16 rounded-xl border p-3 flex items-center justify-between text-left transition-all cursor-pointer ${
                          isSelected
                            ? 'border-[#EC4899] ring-2 ring-[#EC4899]/30 shadow-sm'
                            : 'border-[#DDDDE3] dark:border-white/10 hover:scale-[1.02]'
                        }`}
                        style={{ background: p.preview }}
                      >
                        <span
                          className={`text-xs font-semibold ${
                            p.darkLabel ? 'text-white' : 'text-[#202020]'
                          }`}
                        >
                          {p.label}
                        </span>
                        {isSelected && (
                          <span className="w-5 h-5 rounded-full bg-white text-black flex items-center justify-center shadow-xs">
                            <Check className="w-3 h-3" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <h4 className="text-[11px] font-semibold text-[#6E6E77] dark:text-white/60 uppercase tracking-wider mb-2.5">
                  Solid Colors
                </h4>
                <div className="grid grid-cols-4 gap-2">
                  {PRESET_SOLID_COLORS.map((color) => {
                    const isSelected =
                      selected.type === color.type &&
                      (selected.value === color.value || selected.value === color.darkValue);
                    const isLight = ['#FAFAFB', '#F0F9FF', '#FFF1F2', '#FEF3C7'].includes(
                      color.value
                    );
                    return (
                      <button
                        key={color.label}
                        type="button"
                        onClick={() =>
                          setSelected((prev) => ({
                            type: color.type,
                            value: color.value,
                            brightness: prev.brightness ?? 100,
                          }))
                        }
                        className={`h-12 rounded-xl border flex flex-col items-center justify-center relative transition-all cursor-pointer ${
                          isSelected
                            ? 'border-[#EC4899] ring-2 ring-[#EC4899]/30'
                            : 'border-[#DDDDE3] dark:border-white/10 hover:scale-[1.02]'
                        }`}
                        style={{ backgroundColor: color.value }}
                        title={color.label}
                      >
                        <span
                          className={`text-[10px] font-medium truncate px-1 ${
                            isLight ? 'text-[#222]' : 'text-white'
                          }`}
                        >
                          {color.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <h4 className="text-[11px] font-semibold text-[#6E6E77] dark:text-white/60 uppercase tracking-wider mb-2.5">
                  Custom Photo
                </h4>
                <label className="flex items-center justify-center gap-2 p-3.5 border-2 border-dashed border-[#DDDDE3] dark:border-white/15 hover:border-[#EC4899] rounded-xl cursor-pointer text-xs font-medium text-[#6E6E77] dark:text-white/70 hover:text-[#EC4899] transition-colors">
                  <ImageIcon className="w-4 h-4" />
                  <span>Upload Shared Photo (max 500 KB)</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleCustomUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-[#E5E5EB] dark:border-white/10 bg-[#FAFAFB] dark:bg-[#0E0E13] space-y-3">
          {saveError && (
            <p role="alert" className="text-xs text-red-500">
              {saveError}
            </p>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[#6E6E77] dark:text-white/65">
              Apply changes:
            </span>
            <div className="inline-flex rounded-xl bg-[#EDEDF2] p-0.5 dark:bg-[#1B1B24]">
              {(
                [
                  { value: 'all', label: 'For everyone' },
                  { value: 'me', label: 'For me only' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setScope(opt.value)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                    scope === opt.value
                      ? 'bg-white text-[#202020] shadow-xs dark:bg-[#2A2A36] dark:text-white'
                      : 'text-[#6E6E77] dark:text-white/60'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 rounded-xl text-xs font-medium text-[#6E6E77] dark:text-white/70 hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleApply()}
              disabled={saving}
              style={{ background: accentBg }}
              className="px-5 py-2 rounded-xl text-xs font-semibold text-white hover:opacity-95 transition-opacity shadow-sm cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Applying…' : 'Apply Theme'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
