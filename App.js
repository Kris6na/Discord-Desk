import { useEffect, useState } from 'react';
import { ScrollView, Text, Pressable, BackHandler, Alert, KeyboardAvoidingView } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as Store from 'expo-secure-store';
import { Compose, Settings } from './screens';
import { c, s } from './ui';

const pages = {
  compose: ['New message', 'Plain, embed or Components V2'],
  settings: ['Settings', 'Bot token and default channel'],
};

export default function App() {
  const [page, setPage] = useState('home');
  const [cfg, setCfg] = useState(null);
  useEffect(() => {
    Store.getItemAsync('cfg').then((v) => setCfg(v ? JSON.parse(v) : {})).catch(() => setCfg({}));
  }, []);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (page === 'home') return false;
      setPage('home');
      return true;
    });
    return () => sub.remove();
  }, [page]);
  async function save(next) {
    try {
      await Store.setItemAsync('cfg', JSON.stringify(next));
      setCfg(next);
      setPage('home');
    } catch (e) { Alert.alert('Settings not saved', e.message); }
  }
  const Page = { compose: Compose, settings: Settings }[page];
  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
        <StatusBar style="light" />
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
          <ScrollView key={page} contentContainerStyle={{ padding: 20 }} keyboardShouldPersistTaps="handled">
            {page !== 'home' && <Pressable onPress={() => setPage('home')}><Text style={[s.muted, { fontSize: 16 }]}>‹ Home</Text></Pressable>}
            <Text style={s.title}>{page === 'home' ? 'Discord Desk' : pages[page][0]}</Text>
            {cfg && (Page ? <Page cfg={cfg} save={save} /> : Object.entries(pages).map(([id, [name, hint]]) => (
              <Pressable key={id} onPress={() => setPage(id)} style={[s.card, id === 'compose' && { borderLeftWidth: 4, borderLeftColor: c.accent, paddingVertical: 32 }]}>
                <Text style={[s.text, { fontSize: 20, fontWeight: '700' }]}>{name}</Text>
                <Text style={s.muted}>{hint}</Text>
              </Pressable>
            )))}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
