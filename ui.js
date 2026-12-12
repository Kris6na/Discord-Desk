import { Text, TextInput, Pressable, View, StyleSheet } from 'react-native';
export const c = { bg: '#14181F', card: '#1E2530', text: '#EEF1F6', muted: '#93A0B4', accent: '#4FB6A8' };
export const s = StyleSheet.create({
  title: { color: c.text, fontSize: 28, fontWeight: '700', marginBottom: 16 },
  text: { color: c.text, fontSize: 16 },
  muted: { color: c.muted, fontSize: 14, marginVertical: 6 },
  input: { backgroundColor: c.card, color: c.text, borderRadius: 12, padding: 14, fontSize: 16, marginBottom: 8 },
  card: { backgroundColor: c.card, borderRadius: 16, padding: 20, marginBottom: 12 },
});
export const Field = ({ label, multiline, ...p }) => (
  <View>
    <Text style={s.muted}>{label}</Text>
    <TextInput style={[s.input, multiline && { minHeight: 120, textAlignVertical: 'top' }]}
      multiline={multiline} autoCapitalize="none" placeholderTextColor={c.muted} {...p} />
  </View>
);
export const Button = ({ title, onPress, quiet, disabled }) => (
  <Pressable onPress={onPress} disabled={disabled} style={({ pressed }) => ({
    backgroundColor: quiet ? c.card : c.accent, borderRadius: 12, padding: 14, marginVertical: 4,
    opacity: disabled || pressed ? 0.6 : 1, alignItems: 'center' })}>
    <Text style={{ color: quiet ? c.text : c.bg, fontWeight: '700', fontSize: 16 }}>{title}</Text>
  </Pressable>
);
