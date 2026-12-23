import { Redirect, Tabs } from 'expo-router';
import { Text, View } from 'react-native';
import { useAuth } from '../../src/lib/auth';
import { palette } from '../../src/lib/theme';

/**
 * Five-tab member navigation (product spec: intuitive five-tab system,
 * optimized for Android devices and varying screen sizes).
 */
export default function TabsLayout() {
  const { status, session } = useAuth();
  if (status !== 'ready') return <Redirect href="/(auth)/welcome" />;

  const primary = session?.primaryColor ?? palette.navy;
  const accent = session?.accentColor ?? palette.gold;

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: primary },
        headerTintColor: palette.white,
        headerTitle: session?.tenantName ?? 'Church Connect',
        tabBarActiveTintColor: primary,
        tabBarInactiveTintColor: palette.grey,
        tabBarStyle: { backgroundColor: palette.white, borderTopColor: palette.greyLight },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ color }) => <TabGlyph label="H" color={color} />,
        }}
      />
      <Tabs.Screen
        name="bible"
        options={{
          title: 'Bible',
          tabBarIcon: ({ color }) => <TabGlyph label="B" color={color} />,
        }}
      />
      <Tabs.Screen
        name="give"
        options={{
          title: 'Give',
          tabBarIcon: ({ color }) => <TabGlyph label="G" color={color} accent={accent} />,
        }}
      />
      <Tabs.Screen
        name="events"
        options={{
          title: 'Events',
          tabBarIcon: ({ color }) => <TabGlyph label="E" color={color} />,
        }}
      />
      <Tabs.Screen
        name="more"
        options={{
          title: 'More',
          tabBarIcon: ({ color }) => <TabGlyph label="•••" color={color} />,
        }}
      />
    </Tabs>
  );
}

/** Text glyph tab icon — no icon-font dependency, keeps the app lightweight. */
function TabGlyph({ label, color, accent }: { label: string; color: string; accent?: string }) {
  return (
    <View style={{ alignItems: 'center', justifyContent: 'center', width: 32, height: 26 }}>
      <Text style={{ color: accent ?? color, fontWeight: '800', fontSize: label.length > 1 ? 12 : 16 }}>{label}</Text>
    </View>
  );
}
