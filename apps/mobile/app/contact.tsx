import { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '../src/auth';
import { Button, Card, H1, H2, Muted, Screen } from '../src/ui';
import { colors } from '../src/theme';

type Department = { key: string; label: string; description: string };
type Sent = { accepted: boolean; reference?: string; message?: string };

function requestId() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, character => {
    const value = Math.floor(Math.random() * 16);
    return (character === 'x' ? value : (value & 0x3) | 0x8).toString(16);
  });
}

export default function ContactDepartments() {
  const { client, me } = useAuth();
  const [departments, setDepartments] = useState<Department[]>([]);
  const [department, setDepartment] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [reference, setReference] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    client.request<{ items: Department[] }>('GET', '/contact/departments').then(result => {
      setDepartments(result.items);
      setDepartment(result.items[0]?.key ?? '');
    }).catch(e => setError(e instanceof Error ? e.message : 'Could not load departments.'));
  }, [client]);

  async function send() {
    setBusy(true); setError(''); setReference('');
    try {
      const result = await client.request<Sent>('POST', '/contact/message', { department, subject: subject.trim(), message: message.trim(), requestId: requestId() });
      if (!result.accepted) throw new Error(result.message || 'Your message was not sent.');
      setReference(result.reference || ''); setSubject(''); setMessage('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not send your message.'); }
    finally { setBusy(false); }
  }

  return <Screen>
    <H1>Contact XTRA-CASH</H1>
    <Muted>Choose a team. A reference will be sent to {me?.email || 'your profile email'}.</Muted>
    {reference ? <Card style={{ backgroundColor: '#e9f9ef', borderColor: '#a7e7be' }}><H2>Message sent</H2><Text style={{ color: colors.ink, fontWeight: '800' }}>{reference}</Text><Muted>Reply to the confirmation email to continue.</Muted></Card> : null}
    {error ? <Card style={{ borderColor: colors.red }}><Text style={{ color: colors.red, fontWeight: '700' }}>{error}</Text></Card> : null}
    <Card>
      <H2>Department</H2>
      <View style={{ gap: 8 }}>
        {departments.map(item => <Pressable key={item.key} accessibilityRole="radio" accessibilityState={{ selected: department === item.key }} onPress={() => setDepartment(item.key)} style={{ padding: 12, borderRadius: 14, borderWidth: 1, borderColor: department === item.key ? colors.brand : colors.line, backgroundColor: department === item.key ? '#f6edfb' : colors.white }}>
          <Text style={{ color: colors.ink, fontWeight: '800' }}>{item.label}</Text>
          {department === item.key && <Text style={{ color: colors.muted, fontSize: 12, marginTop: 3 }}>{item.description}</Text>}
        </Pressable>)}
      </View>
    </Card>
    <Card>
      <H2>Message</H2>
      <TextInput accessibilityLabel="Subject" placeholder="Subject" maxLength={140} value={subject} onChangeText={setSubject} style={{ minHeight: 46, borderWidth: 1, borderColor: colors.line, borderRadius: 12, paddingHorizontal: 12, color: colors.ink, marginTop: 8 }} />
      <TextInput accessibilityLabel="Your message" placeholder="Describe what you need." maxLength={4000} multiline textAlignVertical="top" value={message} onChangeText={setMessage} style={{ minHeight: 130, borderWidth: 1, borderColor: colors.line, borderRadius: 12, padding: 12, color: colors.ink, marginTop: 10 }} />
      <Muted style={{ marginTop: 10 }}>Never include passwords, PINs, verification codes or full card security details.</Muted>
    </Card>
    <Button title="Send to department" loading={busy} disabled={!department || subject.trim().length < 3 || message.trim().length < 10} onPress={() => void send()} />
    <Button title="Back" variant="secondary" onPress={() => router.back()} />
  </Screen>;
}
