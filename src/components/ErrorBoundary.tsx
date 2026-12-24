// ── Last line of defence ──────────────────────────────────────────────────
// A render error anywhere below this shows a "try again" screen instead of
// closing the app. Downloaded Feed content is the one thing that changes
// without an app update, so its cache is cleared too: if a bad download
// caused the crash, the next attempt starts from the bundled stories.

import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { clearFeedCache } from '../lib/feed';

interface State { failed: boolean }

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.warn(`[app] render error: ${(error as Error)?.message ?? error}`);
    clearFeedCache();
  }

  render() {
    if (this.state.failed) return <Fallback onRetry={() => this.setState({ failed: false })} />;
    return this.props.children;
  }
}

function Fallback({ onRetry }: { onRetry: () => void }) {
  const { colors, t } = useTheme();
  return (
    <View style={[styles.wrap, { backgroundColor: colors.bg }]}>
      <Text style={[styles.text, { color: colors.text }]}>{t('auth.errGeneric')}</Text>
      <Pressable
        onPress={onRetry}
        accessibilityRole="button"
        style={({ pressed }) => [styles.btn, { backgroundColor: colors.primary }, pressed && { opacity: 0.85 }]}
      >
        <Text style={[styles.btnText, { color: colors.onPrimary }]}>{t('common.tryAgain')}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 20 },
  text: { fontSize: 17, lineHeight: 24, textAlign: 'center' },
  btn: { borderRadius: 999, paddingHorizontal: 28, height: 52, justifyContent: 'center' },
  btnText: { fontSize: 16, fontWeight: '700' },
});
