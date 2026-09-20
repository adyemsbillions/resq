import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { Platform, useColorScheme, type ColorValue } from 'react-native';

import { Colors } from '@/constants/theme';
import { useResQ } from '@/context/ResQProvider';

// Filled icon when the tab is focused, outline otherwise — the standard
// native pattern that was missing here (every tab used the same filled
// glyph regardless of state, so the bar gave no sense of "you are here").
const ICONS: Record<string, { filled: keyof typeof Ionicons.glyphMap; outline: keyof typeof Ionicons.glyphMap }> = {
  index: { filled: 'shield-half', outline: 'shield-half-outline' },
  explore: { filled: 'people', outline: 'people-outline' },
  history: { filled: 'time', outline: 'time-outline' },
  settings: { filled: 'settings', outline: 'settings-outline' },
};

// `color` is ColorValue, not string — expo-router hands the tint through as
// react-native's ColorValue, which can be an OpaqueColorValue on some platforms.
function TabIcon({ name, color, focused }: { name: keyof typeof ICONS; color: ColorValue; focused: boolean }) {
  return <Ionicons name={focused ? ICONS[name].filled : ICONS[name].outline} size={22} color={color} />;
}

export default function AppTabs() {
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const { settings } = useResQ();

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: settings.wakeListeningEnabled ? colors.safe : colors.danger,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
        tabBarStyle: {
          backgroundColor: colors.background,
          borderTopColor: colors.border,
          height: Platform.select({ ios: 84, android: 68, default: 68 }),
          paddingTop: 8,
          // A flat top border reads as a leftover default. A real shadow on
          // the bar's top edge gives the whole layout a sense of layering —
          // content sits *under* chrome, chrome doesn't just sit next to it.
          shadowColor: '#000',
          shadowOffset: { width: 0, height: -4 },
          shadowOpacity: scheme === 'dark' ? 0 : 0.05,
          shadowRadius: 12,
          elevation: 12,
        },
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ color, focused }) => <TabIcon name="index" color={color} focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="explore"
        options={{
          title: 'Contacts',
          tabBarIcon: ({ color, focused }) => <TabIcon name="explore" color={color} focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="history"
        options={{
          title: 'History',
          tabBarIcon: ({ color, focused }) => <TabIcon name="history" color={color} focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          tabBarIcon: ({ color, focused }) => <TabIcon name="settings" color={color} focused={focused} />,
        }}
      />
    </Tabs>
  );
}
