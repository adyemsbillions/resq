import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { Platform, useColorScheme, type ColorValue } from 'react-native';

import { Colors } from '@/constants/theme';
import { useT } from '@/i18n';

// Filled icon when the tab is focused, outline otherwise — the standard
// native pattern that was missing here (every tab used the same filled
// glyph regardless of state, so the bar gave no sense of "you are here").
const ICONS: Record<string, { filled: keyof typeof Ionicons.glyphMap; outline: keyof typeof Ionicons.glyphMap }> = {
  index: { filled: 'shield-half', outline: 'shield-half-outline' },
  explore: { filled: 'people', outline: 'people-outline' },
  history: { filled: 'pulse', outline: 'pulse-outline' },
  settings: { filled: 'settings', outline: 'settings-outline' },
};

function TabIcon({ name, color, focused }: { name: keyof typeof ICONS; color: ColorValue; focused: boolean }) {
  return <Ionicons name={focused ? ICONS[name].filled : ICONS[name].outline} size={22} color={color} />;
}

export default function AppTabs() {
  const scheme = useColorScheme();
  const t = useT();
  const colors = Colors[scheme === 'dark' ? 'dark' : 'light'];

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.textTertiary,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '700', letterSpacing: 0.2 },
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          borderTopWidth: StyleSheetHairline,
          height: Platform.select({ ios: 84, android: 68, default: 68 }),
          paddingTop: 8,
          shadowColor: '#000',
          shadowOffset: { width: 0, height: -4 },
          shadowOpacity: scheme === 'dark' ? 0 : 0.04,
          shadowRadius: 12,
          elevation: 12,
        },
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: t('tab.home'),
          tabBarIcon: ({ color, focused }) => <TabIcon name="index" color={color} focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="explore"
        options={{
          title: t('tab.contacts'),
          tabBarIcon: ({ color, focused }) => <TabIcon name="explore" color={color} focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="history"
        options={{
          title: t('tab.activity'),
          tabBarIcon: ({ color, focused }) => <TabIcon name="history" color={color} focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: t('tab.settings'),
          tabBarIcon: ({ color, focused }) => <TabIcon name="settings" color={color} focused={focused} />,
        }}
      />
    </Tabs>
  );
}

const StyleSheetHairline = Platform.OS === 'android' ? 0.5 : 0.33;
