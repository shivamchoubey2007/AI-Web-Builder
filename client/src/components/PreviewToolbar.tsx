import { LaptopIcon, Maximize2Icon, SlidersHorizontalIcon, SmartphoneIcon, TabletIcon } from 'lucide-react';
import { useState } from 'react';
import {
    clampCustomWidth,
    MAX_CUSTOM_WIDTH,
    MIN_CUSTOM_WIDTH,
    VIEWPORT_PRESET_WIDTHS,
    ZOOM_OPTIONS,
    type PreviewViewportState,
    type ViewportPreset,
} from '@/lib/viewport';

interface PreviewToolbarProps {
    viewport: PreviewViewportState;
    onChange: (next: PreviewViewportState) => void;
    effectiveScale?: number;
}

const PreviewToolbar = ({ viewport, onChange, effectiveScale }: PreviewToolbarProps) => {
    const [customInput, setCustomInput] = useState(String(viewport.customWidth));
    const [widthError, setWidthError] = useState<string | null>(null);

    const selectPreset = (preset: ViewportPreset) => {
        setWidthError(null);
        onChange({ ...viewport, preset });
    };

    const handleCustomWidthChange = (rawValue: string) => {
        setCustomInput(rawValue);
        const parsed = Number(rawValue);
        const clamped = clampCustomWidth(parsed);
        if (clamped === null) {
            setWidthError(`${MIN_CUSTOM_WIDTH}–${MAX_CUSTOM_WIDTH}px`);
            return;
        }
        setWidthError(null);
        onChange({ ...viewport, preset: 'custom', customWidth: clamped });
    };

    const activeWidthLabel =
        viewport.preset === 'desktop'
            ? '100%'
            : `${viewport.preset === 'custom' ? viewport.customWidth : VIEWPORT_PRESET_WIDTHS[viewport.preset]}px`;

    const displayPercent = Math.round((effectiveScale ?? viewport.zoom) * 100);

    return (
        <div className='flex flex-wrap items-center gap-2 bg-gray-950 px-2 py-1 rounded-md border border-gray-800 text-xs'>
            <div className='flex items-center gap-1' role='group' aria-label='Viewport presets'>
                <button
                    type='button'
                    title='Mobile 375px'
                    aria-label='Mobile 375px'
                    onClick={() => selectPreset('mobile-sm')}
                    className={`px-2 py-1 rounded flex items-center gap-1 cursor-pointer transition-colors ${
                        viewport.preset === 'mobile-sm' ? 'bg-indigo-600 text-white' : 'text-gray-300 hover:bg-gray-800'
                    }`}
                >
                    <SmartphoneIcon className='size-3.5' />
                    <span>375</span>
                </button>
                <button
                    type='button'
                    title='Mobile 412px'
                    aria-label='Mobile 412px'
                    onClick={() => selectPreset('mobile-lg')}
                    className={`px-2 py-1 rounded flex items-center gap-1 cursor-pointer transition-colors ${
                        viewport.preset === 'mobile-lg' ? 'bg-indigo-600 text-white' : 'text-gray-300 hover:bg-gray-800'
                    }`}
                >
                    <SmartphoneIcon className='size-4' />
                    <span>412</span>
                </button>
                <button
                    type='button'
                    title='Tablet 768px'
                    aria-label='Tablet 768px'
                    onClick={() => selectPreset('tablet')}
                    className={`px-2 py-1 rounded flex items-center gap-1 cursor-pointer transition-colors ${
                        viewport.preset === 'tablet' ? 'bg-indigo-600 text-white' : 'text-gray-300 hover:bg-gray-800'
                    }`}
                >
                    <TabletIcon className='size-4' />
                    <span>768</span>
                </button>
                <button
                    type='button'
                    title='Desktop 100%'
                    aria-label='Desktop 100%'
                    onClick={() => selectPreset('desktop')}
                    className={`px-2 py-1 rounded flex items-center gap-1 cursor-pointer transition-colors ${
                        viewport.preset === 'desktop' ? 'bg-indigo-600 text-white' : 'text-gray-300 hover:bg-gray-800'
                    }`}
                >
                    <LaptopIcon className='size-4' />
                </button>
            </div>

            <div className='flex items-center gap-1 border-l border-gray-800 pl-2'>
                <SlidersHorizontalIcon className='size-3.5 text-gray-400' />
                <input
                    type='number'
                    aria-label='Custom viewport width'
                    min={MIN_CUSTOM_WIDTH}
                    max={MAX_CUSTOM_WIDTH}
                    value={customInput}
                    onFocus={() => {
                        if (viewport.preset !== 'custom') {
                            const fallback = VIEWPORT_PRESET_WIDTHS[viewport.preset] ?? viewport.customWidth;
                            setCustomInput(String(fallback));
                        }
                    }}
                    onChange={(e) => handleCustomWidthChange(e.target.value)}
                    className={`w-16 bg-gray-900 border rounded px-1.5 py-0.5 text-xs text-gray-200 outline-none ${
                        widthError ? 'border-rose-500' : 'border-gray-700 focus:border-indigo-500'
                    }`}
                />
                <span className='text-gray-500'>px</span>
                {widthError && (
                    <span className='text-[10px] text-rose-400' role='alert'>
                        {widthError}
                    </span>
                )}
            </div>

            <div className='flex items-center gap-1 border-l border-gray-800 pl-2'>
                <select
                    aria-label='Zoom level'
                    value={viewport.zoom}
                    disabled={viewport.fitToScreen}
                    onChange={(e) =>
                        onChange({
                            ...viewport,
                            fitToScreen: false,
                            zoom: Number(e.target.value),
                        })
                    }
                    className='bg-gray-900 border border-gray-700 rounded px-1.5 py-0.5 text-xs text-gray-200 disabled:opacity-50'
                >
                    {ZOOM_OPTIONS.map((z) => (
                        <option key={z} value={z}>
                            {Math.round(z * 100)}%
                        </option>
                    ))}
                </select>
                <button
                    type='button'
                    aria-label='Fit to screen'
                    onClick={() => onChange({ ...viewport, fitToScreen: !viewport.fitToScreen })}
                    className={`px-2 py-0.5 rounded flex items-center gap-1 cursor-pointer transition-colors ${
                        viewport.fitToScreen ? 'bg-indigo-600 text-white' : 'bg-gray-900 text-gray-300 hover:bg-gray-800'
                    }`}
                >
                    <Maximize2Icon className='size-3' />
                    <span>Fit</span>
                </button>
                <span className='text-[11px] text-gray-400 ml-1' data-testid='viewport-readout'>
                    {activeWidthLabel} • {displayPercent}%
                </span>
            </div>
        </div>
    );
};

export default PreviewToolbar;
