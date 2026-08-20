import React from 'react';
import type { WidgetTaskHandlerProps } from 'react-native-android-widget';
import { getTodayTimings } from '../lib/prayer-service';
import { AllSalahWidget } from './AllSalahWidget';
import { NextSalahWidget } from './NextSalahWidget';
import { computeWidgetData, EMPTY_WIDGET_DATA, WidgetData } from './widgetData';
import type { WidgetTheme } from './widgetTheme';

/**
 * Each widget ships in a light and a dark flavour, registered as separate
 * providers so both show up in the launcher's widget picker.
 */
export const WIDGET_VARIANTS: Record<string, { kind: 'next' | 'all'; theme: WidgetTheme }> = {
  NextSalah: { kind: 'next', theme: 'dark' },
  NextSalahLight: { kind: 'next', theme: 'light' },
  AllSalah: { kind: 'all', theme: 'dark' },
  AllSalahLight: { kind: 'all', theme: 'light' },
};

export function renderVariant(name: string, data: WidgetData) {
  const variant = WIDGET_VARIANTS[name] ?? WIDGET_VARIANTS.NextSalah;
  return variant.kind === 'next'
    ? <NextSalahWidget data={data} theme={variant.theme} />
    : <AllSalahWidget data={data} theme={variant.theme} />;
}

/**
 * Headless handler invoked by Android for every widget lifecycle event
 * (added / periodic update / resized / click). It has no React context, so it
 * reads prayer data straight from storage/network and renders the widget tree.
 */
export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  const name = props.widgetInfo.widgetName;

  switch (props.widgetAction) {
    case 'WIDGET_ADDED':
    case 'WIDGET_UPDATE':
    case 'WIDGET_RESIZED': {
      let data: WidgetData = EMPTY_WIDGET_DATA;
      try {
        data = computeWidgetData(await getTodayTimings());
      } catch {
        // fall back to the "open app" placeholder
      }
      props.renderWidget(renderVariant(name, data));
      break;
    }
    // clickAction="OPEN_APP" launches the app automatically; nothing to do here.
    case 'WIDGET_CLICK':
    case 'WIDGET_DELETED':
    default:
      break;
  }
}
