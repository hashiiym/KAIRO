import React, { useState, useEffect } from 'react';
import Modal from '../ui/Modal';
import RetroWindow from '../RetroWindow';
import RetroButton from '../ui/RetroButton';
import KaiCompanionSvg from './KaiCompanionSvg';
import {
  DEFAULT_KAI_PREFERENCES,
  KAI_BASE_WIDGET_SIZE,
  KAI_COLOR_PRESETS,
  KAI_HOME_POSITIONS,
  KAI_MIN_SIZE_PCT,
  KAI_MAX_SIZE_PCT,
  KAI_MOVEMENT_PERSONALITIES,
  KAI_PREVIEW_EXPRESSIONS,
  KAI_SWATCHES,
  KAI_TOOLBAR_STYLES,
  detectMatchingPresetId,
  sanitizeKaiPreferences,
} from '../../utils/kaiPreferences';
import { sound } from '../../utils/audio';
import { Check, RotateCcw, Sparkles, SlidersHorizontal, Eye, Compass } from 'lucide-react';

function ColorChannelRow({ label, value, swatches, onChange }) {
  const normalized = String(value || '').toUpperCase();
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="font-bold text-[var(--kairo-fg)]">{label}</span>
        <span className="font-mono text-[10px] px-1.5 py-0.5 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] rounded-[2px] text-[var(--kairo-muted)]">
          {normalized}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {swatches.map((hex) => {
          const active = hex.toUpperCase() === normalized;
          return (
            <button
              key={hex}
              type="button"
              onClick={() => {
                sound.playClick?.();
                onChange(hex);
              }}
              aria-label={`Select ${label} color ${hex}`}
              title={hex}
              style={{ backgroundColor: hex }}
              className={`w-6 h-6 rounded-[2px] border cursor-pointer transition-transform ${
                active
                  ? 'border-[#F3701E] ring-2 ring-[#F3701E]/60 scale-105'
                  : 'border-[var(--kairo-border-strong)] hover:scale-105'
              }`}
            />
          );
        })}
        <label
          className="inline-flex items-center gap-1 px-2 h-6 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] hover:border-[var(--kairo-border-strong)] rounded-[2px] text-[10px] font-mono text-[var(--kairo-fg)] cursor-pointer"
          title={`Custom ${label} color picker`}
        >
          <span>Pick</span>
          <input
            type="color"
            value={/^#[0-9a-fA-F]{6}$/.test(normalized) ? normalized : '#E8D8C9'}
            onChange={(e) => onChange(e.target.value.toUpperCase())}
            aria-label={`Custom ${label} color picker`}
            className="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"
          />
        </label>
      </div>
    </div>
  );
}

function PreferenceToggle({ label, hint, checked, onChange }) {
  return (
    <label className="flex items-center justify-between gap-2.5 p-2 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] rounded-[var(--kairo-radius)] cursor-pointer hover:border-[var(--kairo-border-strong)] transition-colors">
      <div className="min-w-0">
        <div className="text-[11px] font-bold text-[var(--kairo-fg)] leading-tight">{label}</div>
        {hint && <div className="text-[10px] text-[var(--kairo-muted)] mt-0.5 leading-snug">{hint}</div>}
      </div>
      <input
        type="checkbox"
        checked={Boolean(checked)}
        onChange={(e) => {
          sound.playClick?.();
          onChange(e.target.checked);
        }}
        className="w-4 h-4 accent-[#F3701E] shrink-0 cursor-pointer"
      />
    </label>
  );
}

/**
 * KAI Studio — Companion Personalization Modal.
 * Renders the exact KaiCompanionSvg component with live expression demos,
 * 6 presets, custom color swatches + pickers, size scaling, movement personality,
 * and account-scoped persistence (Apply / Cancel / Reset).
 */
export default function KaiStudioModal({
  isOpen,
  onClose,
  savedPreferences = DEFAULT_KAI_PREFERENCES,
  onApply,
  reducedMotion = false,
}) {
  const [draft, setDraft] = useState(() => sanitizeKaiPreferences(savedPreferences));
  const [activeTab, setActiveTab] = useState('appearance'); // 'appearance' | 'behavior'
  const [previewExpression, setPreviewExpression] = useState('idle');
  const [darkStage, setDarkStage] = useState(true);

  useEffect(() => {
    if (isOpen) {
      setDraft(sanitizeKaiPreferences(savedPreferences));
      setPreviewExpression('idle');
    }
  }, [isOpen, savedPreferences]);

  const handleSelectPreset = (preset) => {
    sound.playClick?.();
    setDraft((prev) => ({
      ...prev,
      presetId: preset.id,
      shellColor: preset.shellColor,
      lowerBodyColor: preset.lowerBodyColor,
      eyeColor: preset.eyeColor,
      ledGlowColor: preset.ledGlowColor,
    }));
  };

  const updateColorField = (field, hex) => {
    setDraft((prev) => {
      const next = { ...prev, [field]: hex.toUpperCase() };
      return {
        ...next,
        presetId: detectMatchingPresetId(next),
      };
    });
  };

  const handleReset = () => {
    sound.playClick?.();
    setDraft({ ...DEFAULT_KAI_PREFERENCES });
    setPreviewExpression('idle');
  };

  const handleCancel = () => {
    sound.playClick?.();
    setDraft(sanitizeKaiPreferences(savedPreferences));
    onClose?.();
  };

  const handleApply = () => {
    sound.playComplete?.();
    onApply?.(sanitizeKaiPreferences(draft));
    onClose?.();
  };

  const previewPixelSize = Math.round((KAI_BASE_WIDGET_SIZE * (draft.sizePct || 100)) / 100);
  const activePresetMeta = KAI_COLOR_PRESETS.find((p) => p.id === draft.presetId);

  return (
    <Modal isOpen={isOpen} onClose={handleCancel} maxWidth="max-w-3xl" fullScreenMobile>
      <RetroWindow
        title="KAI STUDIO"
        subtitle="COMPANION PERSONALIZATION"
        onClose={handleCancel}
        icon={<Sparkles className="w-3.5 h-3.5 text-[#F3701E]" />}
        className="h-full md:h-auto max-h-[100dvh] md:max-h-[90vh]"
        bodyClassName="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 font-mono text-xs space-y-3"
      >
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
          {/* Left Column: Live KAI-01 Preview & 8 Expression Demonstrations */}
          <div className="md:col-span-5 flex flex-col gap-2.5">
            <div
              data-testid="kai-studio-preview-stage"
              className={`border-[1.5px] border-[var(--kairo-border-strong)] rounded-[var(--kairo-radius)] p-3 flex flex-col justify-between min-h-[210px] transition-colors ${
                darkStage ? 'bg-[#181B20] text-[#F7F0E8]' : 'bg-[var(--kairo-elevated)] text-[var(--kairo-fg)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[10px]">
                <span className="font-pixel font-bold tracking-wider">
                  {activePresetMeta ? activePresetMeta.name.toUpperCase() : 'CUSTOM'} · {draft.sizePct}%
                </span>
                <button
                  type="button"
                  onClick={() => {
                    sound.playClick?.();
                    setDarkStage((v) => !v);
                  }}
                  className="px-1.5 py-0.5 border border-current/30 rounded-[2px] text-[9px] cursor-pointer hover:border-[#F3701E]"
                >
                  {darkStage ? 'Dark Stage' : 'Theme Stage'}
                </button>
              </div>

              <div className="flex-1 flex items-center justify-center py-3 min-h-[130px]">
                <KaiCompanionSvg
                  expression={previewExpression}
                  size={previewPixelSize}
                  preferences={draft}
                  reducedMotion={reducedMotion}
                />
              </div>

              <div className="flex items-center justify-between gap-2 text-[10px] opacity-80 border-t border-current/15 pt-1.5">
                <span>Render: {previewPixelSize}px</span>
                <span className="capitalize">
                  {draft.movementPersonality} · {draft.visible ? 'Visible' : 'Hidden'}
                </span>
              </div>
            </div>

            {/* 8 Expression Demo Selector (Zero AI Requests) */}
            <div className="border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-pixel text-[10px] font-bold text-[var(--kairo-fg)] uppercase flex items-center gap-1">
                  <Eye className="w-3 h-3 text-[#4B607F]" />
                  Expression Preview
                </span>
                <span className="text-[9px] text-[var(--kairo-muted)]">Local only</span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {KAI_PREVIEW_EXPRESSIONS.map((item) => {
                  const active = previewExpression === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        sound.playClick?.();
                        setPreviewExpression(item.id);
                      }}
                      className={`min-h-[30px] md:min-h-0 px-1.5 py-1 border rounded-[var(--kairo-radius)] text-[10px] font-semibold cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#F3701E] text-[#1B1B1B] border-[#1B1B1B] font-bold'
                          : 'bg-[var(--kairo-surface)] text-[var(--kairo-fg)] border-[var(--kairo-border-subtle)] hover:border-[var(--kairo-border-strong)]'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Column: Appearance vs Movement & Behavior Tabs */}
          <div className="md:col-span-7 flex flex-col gap-3 min-w-0">
            <div role="tablist" className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'appearance'}
                onClick={() => {
                  sound.playClick?.();
                  setActiveTab('appearance');
                }}
                className={`min-h-[36px] md:min-h-0 py-1.5 px-3 border rounded-[var(--kairo-radius)] font-pixel text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  activeTab === 'appearance'
                    ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] border-[var(--kairo-border-strong)]'
                    : 'bg-[var(--kairo-surface)] text-[var(--kairo-fg)] border-[var(--kairo-border-subtle)] hover:border-[var(--kairo-border-strong)]'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Appearance</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'behavior'}
                onClick={() => {
                  sound.playClick?.();
                  setActiveTab('behavior');
                }}
                className={`min-h-[36px] md:min-h-0 py-1.5 px-3 border rounded-[var(--kairo-radius)] font-pixel text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  activeTab === 'behavior'
                    ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] border-[var(--kairo-border-strong)]'
                    : 'bg-[var(--kairo-surface)] text-[var(--kairo-fg)] border-[var(--kairo-border-subtle)] hover:border-[var(--kairo-border-strong)]'
                }`}
              >
                <Compass className="w-3.5 h-3.5" />
                <span>Movement &amp; Controls</span>
              </button>
            </div>

            {activeTab === 'appearance' ? (
              <div className="space-y-3">
                {/* 6 Color Presets */}
                <div className="border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5 space-y-2">
                  <div className="font-pixel text-[10px] font-bold text-[var(--kairo-fg)] uppercase">
                    Character Presets
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {KAI_COLOR_PRESETS.map((preset) => {
                      const active = draft.presetId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => handleSelectPreset(preset)}
                          className={`p-2 border rounded-[var(--kairo-radius)] text-left cursor-pointer transition-colors ${
                            active
                              ? 'border-[#F3701E] bg-[var(--kairo-surface)] shadow-[2px_2px_0px_var(--kairo-border-strong)]'
                              : 'border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] hover:border-[var(--kairo-border-strong)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[11px] font-bold text-[var(--kairo-fg)] truncate">
                              {preset.name}
                            </span>
                            {active && <Check className="w-3 h-3 text-[#F3701E] shrink-0" />}
                          </div>
                          <div className="flex items-center gap-1 mt-1.5">
                            <span
                              className="w-3.5 h-3.5 rounded-[2px] border border-black/40"
                              style={{ backgroundColor: preset.shellColor }}
                              title="Shell"
                            />
                            <span
                              className="w-3.5 h-3.5 rounded-[2px] border border-black/40"
                              style={{ backgroundColor: preset.lowerBodyColor }}
                              title="Lower Body"
                            />
                            <span
                              className="w-3.5 h-3.5 rounded-[2px] border border-black/40"
                              style={{ backgroundColor: preset.eyeColor }}
                              title="Eyes"
                            />
                            <span
                              className="w-3.5 h-3.5 rounded-[2px] border border-black/40"
                              style={{ backgroundColor: preset.ledGlowColor }}
                              title="LED Glow"
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Independent Color Channels */}
                <div className="border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5 space-y-2.5">
                  <div className="font-pixel text-[10px] font-bold text-[var(--kairo-fg)] uppercase">
                    Custom Colors
                  </div>
                  <ColorChannelRow
                    label="Shell"
                    value={draft.shellColor}
                    swatches={KAI_SWATCHES.shell}
                    onChange={(hex) => updateColorField('shellColor', hex)}
                  />
                  <ColorChannelRow
                    label="Lower Body"
                    value={draft.lowerBodyColor}
                    swatches={KAI_SWATCHES.lowerBody}
                    onChange={(hex) => updateColorField('lowerBodyColor', hex)}
                  />
                  <ColorChannelRow
                    label="Eye Color"
                    value={draft.eyeColor}
                    swatches={KAI_SWATCHES.eyes}
                    onChange={(hex) => updateColorField('eyeColor', hex)}
                  />
                  <ColorChannelRow
                    label="LED & Antenna Glow"
                    value={draft.ledGlowColor}
                    swatches={KAI_SWATCHES.ledGlow}
                    onChange={(hex) => updateColorField('ledGlowColor', hex)}
                  />
                </div>

                {/* Size & LED Intensity Sliders */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <label htmlFor="kai-size-slider" className="font-bold text-[var(--kairo-fg)]">
                        Companion Size
                      </label>
                      <span className="font-bold text-[#F3701E]">{draft.sizePct}%</span>
                    </div>
                    <input
                      id="kai-size-slider"
                      type="range"
                      min={KAI_MIN_SIZE_PCT}
                      max={KAI_MAX_SIZE_PCT}
                      step={5}
                      value={draft.sizePct}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, sizePct: Number(e.target.value) }))
                      }
                      className="w-full accent-[#F3701E] cursor-pointer"
                    />
                    <div className="flex justify-between text-[9px] text-[var(--kairo-muted)]">
                      <span>60%</span>
                      <span>100% (Default)</span>
                      <span>140%</span>
                    </div>
                  </div>

                  <div className="border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <label htmlFor="kai-glow-slider" className="font-bold text-[var(--kairo-fg)]">
                        LED Glow Intensity
                      </label>
                      <span className="font-bold text-[#F3701E]">{draft.ledGlowIntensity}%</span>
                    </div>
                    <input
                      id="kai-glow-slider"
                      type="range"
                      min={20}
                      max={100}
                      step={5}
                      value={draft.ledGlowIntensity}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, ledGlowIntensity: Number(e.target.value) }))
                      }
                      className="w-full accent-[#F3701E] cursor-pointer"
                    />
                    <div className="flex justify-between text-[9px] text-[var(--kairo-muted)]">
                      <span>Subtle</span>
                      <span>Standard</span>
                      <span>Bright</span>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Movement Personality */}
                <div className="border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-pixel text-[10px] font-bold text-[var(--kairo-fg)] uppercase">
                      Movement Personality (Local Only)
                    </span>
                    {reducedMotion && (
                      <span className="text-[9px] text-[#F3701E] font-bold">
                        Reduced Motion Active
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                    {Object.values(KAI_MOVEMENT_PERSONALITIES).map((item) => {
                      const active = draft.movementPersonality === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            sound.playClick?.();
                            setDraft((prev) => ({ ...prev, movementPersonality: item.id }));
                          }}
                          className={`p-2 border rounded-[var(--kairo-radius)] text-left cursor-pointer transition-colors ${
                            active
                              ? 'border-[#F3701E] bg-[var(--kairo-surface)] shadow-[2px_2px_0px_var(--kairo-border-strong)]'
                              : 'border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] hover:border-[var(--kairo-border-strong)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-[var(--kairo-fg)]">
                            <span>{item.label}</span>
                            {active && <Check className="w-3 h-3 text-[#F3701E]" />}
                          </div>
                          <p className="text-[9.5px] text-[var(--kairo-muted)] mt-1 leading-snug">
                            {item.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Behavior & Visual Toggles */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  <PreferenceToggle
                    label="Autonomous Roaming"
                    hint="Glide smoothly between safe screen corners"
                    checked={draft.roamingEnabled}
                    onChange={(v) => setDraft((p) => ({ ...p, roamingEnabled: v }))}
                  />
                  <PreferenceToggle
                    label="Cursor-Following Eyes"
                    hint="Track pointer movement locally"
                    checked={draft.cursorFollowEyes}
                    onChange={(v) => setDraft((p) => ({ ...p, cursorFollowEyes: v }))}
                  />
                  <PreferenceToggle
                    label="Natural Blinking"
                    hint="Gentle periodic eye blinks"
                    checked={draft.blinkingEnabled}
                    onChange={(v) => setDraft((p) => ({ ...p, blinkingEnabled: v }))}
                  />
                  <PreferenceToggle
                    label="Floating Animation"
                    hint="Subtle zero-gravity chassis hover"
                    checked={draft.floatingAnimationEnabled}
                    onChange={(v) => setDraft((p) => ({ ...p, floatingAnimationEnabled: v }))}
                  />
                  <PreferenceToggle
                    label="Hover Shadow"
                    hint="Ground thruster halo underneath KAI"
                    checked={draft.hoverShadowEnabled}
                    onChange={(v) => setDraft((p) => ({ ...p, hoverShadowEnabled: v }))}
                  />
                  <PreferenceToggle
                    label="Companion Visibility"
                    hint="Show floating KAI on workspace"
                    checked={draft.visible}
                    onChange={(v) => setDraft((p) => ({ ...p, visible: v }))}
                  />
                </div>

                {/* Home Position & Toolbar Style */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5 space-y-1.5">
                    <div className="font-pixel text-[10px] font-bold text-[var(--kairo-fg)] uppercase">
                      Default Home Corner
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {KAI_HOME_POSITIONS.map((hp) => {
                        const active = draft.homePosition === hp.id;
                        return (
                          <button
                            key={hp.id}
                            type="button"
                            onClick={() => {
                              sound.playClick?.();
                              setDraft((p) => ({ ...p, homePosition: hp.id }));
                            }}
                            className={`min-h-[30px] md:min-h-0 px-2 py-1 border rounded-[var(--kairo-radius)] text-[10px] font-semibold cursor-pointer ${
                              active
                                ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] border-[var(--kairo-border-strong)]'
                                : 'bg-[var(--kairo-surface)] text-[var(--kairo-fg)] border-[var(--kairo-border-subtle)] hover:border-[var(--kairo-border-strong)]'
                            }`}
                          >
                            {hp.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="border border-[var(--kairo-border-subtle)] bg-[var(--kairo-elevated)] rounded-[var(--kairo-radius)] p-2.5 space-y-1.5">
                    <div className="font-pixel text-[10px] font-bold text-[var(--kairo-fg)] uppercase">
                      Toolbar Transparency
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {KAI_TOOLBAR_STYLES.map((ts) => {
                        const active = draft.toolbarStyle === ts.id;
                        return (
                          <button
                            key={ts.id}
                            type="button"
                            onClick={() => {
                              sound.playClick?.();
                              setDraft((p) => ({ ...p, toolbarStyle: ts.id }));
                            }}
                            className={`min-h-[30px] md:min-h-0 px-2 py-1 border rounded-[var(--kairo-radius)] text-[10px] font-semibold cursor-pointer ${
                              active
                                ? 'bg-[var(--kairo-primary)] text-[var(--kairo-primary-fg)] border-[var(--kairo-border-strong)]'
                                : 'bg-[var(--kairo-surface)] text-[var(--kairo-fg)] border-[var(--kairo-border-subtle)] hover:border-[var(--kairo-border-strong)]'
                            }`}
                          >
                            {ts.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions: Reset to Default / Cancel / Apply */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--kairo-border-subtle)]">
          <button
            type="button"
            onClick={handleReset}
            className="min-h-[36px] md:min-h-0 px-2.5 py-1.5 border border-[var(--kairo-border-subtle)] bg-[var(--kairo-surface)] hover:border-[var(--kairo-border-strong)] text-[var(--kairo-fg)] rounded-[var(--kairo-radius)] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset to Default</span>
          </button>

          <div className="flex items-center gap-2 ml-auto">
            <RetroButton variant="outline" onClick={handleCancel}>
              Cancel
            </RetroButton>
            <RetroButton variant="accent" onClick={handleApply}>
              <Check className="w-3.5 h-3.5" />
              <span>Apply Customization</span>
            </RetroButton>
          </div>
        </div>
      </RetroWindow>
    </Modal>
  );
}
