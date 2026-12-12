import { useState, useEffect } from 'react';
import Cache from '@react-native-async-storage/async-storage';
import { Text, View, Alert, Switch } from 'react-native';
import { Field, Button, s, c } from './ui';
import Preview from './preview';
import Boxes from './boxes';
import { discord, buildMessage, check } from './api';

export function Compose({ cfg }) {
  const [type, setType] = useState('Plain');
  const [channel, setChannel] = useState(cfg.channel || '');
  const [list, setList] = useState([]);
  const [f, setF] = useState({});
  const [mentions, setMentions] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (k) => (v) => setF((old) => ({ ...old, [k]: v }));
  const [open, setOpen] = useState(false);
  const [updated, setUpdated] = useState(null);
  const [loading, setLoading] = useState(false);
  const picked = list.find((x) => x.id === channel);
  const bot = (cfg.token || '').split('.')[0];
  useEffect(() => {
    Cache.getItem('channels').then((v) => {
      const saved = v && JSON.parse(v);
      if (saved && saved.bot === bot) { setList(saved.list); setUpdated(saved.time); }
    }).catch(() => {});
  }, []);

  const message = buildMessage(type, f, mentions);
  const problem = check(message);
  async function load() {
    setLoading(true);
    try {
      const guilds = await discord(cfg.token, '/users/@me/guilds');
      const all = [];
      for (const g of guilds) {
        const chs = await discord(cfg.token, `/guilds/${g.id}/channels`);
        chs.filter((x) => x.type === 0 || x.type === 5)
          .forEach((x) => all.push({ id: x.id, name: `#${x.name} in ${g.name}` }));
      }
      setList(all);
      const time = new Date().toLocaleString();
      setUpdated(time);
      Cache.setItem('channels', JSON.stringify({ bot, time, list: all })).catch(() => {});
    } catch (e) { Alert.alert('Could not load channels', e.message); }
    setLoading(false);
  }
  async function send() {
    setBusy(true);
    try {
      await discord(cfg.token, `/channels/${channel}/messages`, message);
      setF({});
      Alert.alert('Message sent');
    } catch (e) { Alert.alert('Message not sent', e.message); }
    setBusy(false);
  }
  const confirm = () => Alert.alert('Send this message?', picked?.name || `Channel ${channel}`,
    [{ text: 'Cancel' }, { text: 'Send', onPress: send }]);

  return (
    <View>
      <Field label="Channel ID" value={channel} onChangeText={setChannel} keyboardType="number-pad" />
      {picked && <Text style={s.muted}>{picked.name}</Text>}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 2 }}><Button quiet title={open ? 'Hide channels' : 'Choose channel'}
          onPress={() => { setOpen(!open); if (!open && !list.length && cfg.token) load(); }} /></View>
        <View style={{ flex: 1 }}><Button quiet title={loading ? 'Loading…' : '↻ Refresh'} onPress={load} disabled={loading || !cfg.token} /></View>
      </View>
      {updated && <Text style={s.muted}>Channel list updated {updated}</Text>}
      {open && list.map((x) => <Button key={x.id} quiet={x.id !== channel} title={x.name} onPress={() => { setChannel(x.id); setOpen(false); }} />)}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
        {['Plain', 'Embed', 'Components'].map((t) => (
          <View key={t} style={{ flex: 1 }}><Button quiet={t !== type} title={t === 'Components' ? 'V2' : t} onPress={() => setType(t)} /></View>
        ))}
      </View>
      {type === 'Components' ? <Boxes boxes={f.boxes || []} onChange={set('boxes')} /> : <>
        {type === 'Embed' && <Field label="Title" value={f.title || ''} onChangeText={set('title')} autoCapitalize="sentences" />}
        <Field label="Message" multiline value={f.body || ''} onChangeText={set('body')} autoCapitalize="sentences" />
        {type === 'Embed' && <>
          <Field label="Color (hex)" value={f.color || ''} onChangeText={set('color')} placeholder="4FB6A8" />
          <Field label="Image URL (optional)" value={f.image || ''} onChangeText={set('image')} />
        </>}
      </>}
      <Preview message={message} channels={list} />
      {problem ? <Text style={s.muted}>{problem}</Text> : null}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginVertical: 12 }}>
        <Text style={s.text}>Allow mentions to ping</Text>
        <Switch value={mentions} onValueChange={setMentions} trackColor={{ true: c.accent }} />
      </View>
      <Button title={busy ? 'Sending…' : 'Send message'} onPress={confirm} disabled={busy || !cfg.token || !channel || !!problem} />
      {!cfg.token && <Text style={s.muted}>Add your bot token in Settings first.</Text>}
    </View>
  );
}

export function Settings({ cfg, save }) {
  const [d, setD] = useState(cfg);
  const field = (k, label, extra) => <Field label={label} value={d[k] || ''} onChangeText={(v) => setD({ ...d, [k]: v.trim() })} {...extra} />;
  return (
    <View>
      {field('token', 'Bot token', { secureTextEntry: true })}
      {field('channel', 'Default channel ID')}
      <Button title="Save settings" onPress={() => save(d)} />
    </View>
  );
}
