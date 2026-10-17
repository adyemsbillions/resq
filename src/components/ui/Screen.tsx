import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';

/**
 * Standard tab screen: safe area, a bounded scroll column, and a large title
 * header with an optional trailing control. Every tab uses this so spacing,
 * width and the title treatment are identical across the app.
 */
export function Screen({
  title,
  subtitle,
  right,
  children,
  overlay,
}: {
  title?: string;
  subtitle?: string;
  right?: ReactNode;
  children: ReactNode;
  /** Modals / sheets rendered outside the scroll view. */
  overlay?: ReactNode;
}) {
  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <ScrollView
          // Bounded outer style: with alignItems:'center' on the parent, an
          // unbounded ScrollView sizes off its content and text stops wrapping.
          style={styles.scrollFlex}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          {title ? (
            <View style={styles.header}>
              <View style={styles.headerText}>
                <ThemedText type="title" accessibilityRole="header">
                  {title}
                </ThemedText>
                {subtitle ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    {subtitle}
                  </ThemedText>
                ) : null}
              </View>
              {right}
            </View>
          ) : null}
          {children}
        </ScrollView>
      </SafeAreaView>
      {overlay}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safeArea: { flex: 1, alignItems: 'center' },
  scrollFlex: { flex: 1, width: '100%' },
  scroll: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Spacing.three + 4,
    paddingTop: Spacing.three,
    paddingBottom: BottomTabInset + Spacing.five,
    gap: Spacing.three,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.three,
    marginBottom: Spacing.one,
  },
  headerText: { flex: 1, minWidth: 0, gap: Spacing.one },
});
