import { View, Text } from 'react-native';
import {
  Button,
  FocusScrollView,
  ScreenHeader,
  useTheme,
} from './ui';

export function EditHistoryWindow({ history, loadingId, onPick, onDelete, onClear, onBack }) {
  const { colors, styles } = useTheme();
  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader title="Sent Messages" onBack={onBack} />

      <FocusScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 42 }}
      >
        {history.length === 0 ? (
          <View style={styles.card}>
            <Text style={[styles.muted, { textAlign: 'center', paddingVertical: 16, marginBottom: 0 }]}>
              No recently sent messages on this device yet.
            </Text>
          </View>
        ) : (
          history.map((item) => (
            <View key={item.id} style={styles.card}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  marginBottom: 2,
                }}
              >
                <Text numberOfLines={1} style={[styles.medium, { flex: 1 }]}>
                  {item.channelName || 'Discord Channel'}
                </Text>
                {item.senderName ? (
                  <Text numberOfLines={1} style={[styles.smallMedium, { color: colors.accent }]}>
                    {item.senderName}
                  </Text>
                ) : null}
              </View>
              <Text numberOfLines={2} style={[styles.muted, { marginBottom: 10 }]}>
                {item.snippet || '(Attachment / Embed / Components)'}
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Button
                    compact
                    title={loadingId === item.id ? 'Loading...' : 'Edit'}
                    icon="edit-2"
                    disabled={!!loadingId}
                    onPress={() => onPick(item)}
                    style={{ paddingHorizontal: 8 }}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Button
                    compact
                    danger
                    title="Delete"
                    icon="trash-2"
                    disabled={!!loadingId}
                    onPress={() => onDelete(item)}
                    style={{ paddingHorizontal: 8 }}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Button
                    compact
                    quiet
                    title="Clear"
                    icon="x"
                    disabled={!!loadingId}
                    onPress={() => onClear(item)}
                    style={{ paddingHorizontal: 8 }}
                  />
                </View>
              </View>
            </View>
          ))
        )}
      </FocusScrollView>
    </View>
  );
}
