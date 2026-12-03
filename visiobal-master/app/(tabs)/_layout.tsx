import { Tabs } from 'expo-router';

import { useTheme } from '@/src/context/ThemeContext';
import { TabBar } from '@/src/ui/kit';

export default function TabsLayout() {
  const { theme } = useTheme();

  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: theme.bg } }}
    >
      <Tabs.Screen name="control" />
      <Tabs.Screen name="sound" />
      <Tabs.Screen name="soundboard" />
      <Tabs.Screen name="settings" />
    </Tabs>
  );
}
