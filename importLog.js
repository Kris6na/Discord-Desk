import { useState } from 'react';
import { Text, View, ScrollView } from 'react-native';
import { Button, CenterModal, useTheme } from './ui';

export function useImportLog() {
  const [lines, setLines] = useState(null);
  const [busy, setBusy] = useState(false);
  const log = async (text) => {
    setLines((prev) => [...(prev || []), text]);
    // Let the screen draw before the next step
    await new Promise((done) => setTimeout(done, 50));
  };
  return {
    lines,
    busy,
    log,
    start: () => {
      setBusy(true);
      setLines([]);
    },
    finish: () => setBusy(false),
    close: () => setLines(null),
  };
}

export function ImportLogModal({ state }) {
  const { colors, styles } = useTheme();
  const { lines, busy, close } = state;
  return (
    <CenterModal visible={!!lines} onClose={() => !busy && close()} padding={18}>
      <View
        style={{
          backgroundColor: colors.card,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: colors.border,
          padding: 16,
        }}
      >
        <Text style={[styles.title, { marginBottom: 12 }]}>
          {busy ? 'Importing...' : 'Import log'}
        </Text>
        <ScrollView style={{ maxHeight: 320, marginBottom: 12 }}>
          {(lines || []).map((line, i) => (
            <Text key={i} selectable style={{ color: colors.text, fontSize: 12, marginBottom: 4 }}>
              {line}
            </Text>
          ))}
        </ScrollView>
        <Button compact title="Close" disabled={busy} onPress={close} />
      </View>
    </CenterModal>
  );
}
