import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useHub } from '../context/HubContext';
import { COLORS } from '../theme/colors';

export function AuthScreen() {
  const { apiBaseUrl, setApiBaseUrl, login, register } = useHub();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [serverUrl, setServerUrl] = useState(apiBaseUrl);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit() {
    setError(null);
    const cleanedServer = serverUrl.trim().replace(/\/+$/, '');
    if (!cleanedServer || !/^https?:\/\//i.test(cleanedServer)) {
      setError('Informe a URL do backend iniciando com https:// ou http://.');
      return;
    }
    if (mode === 'register' && name.trim().length < 2) {
      setError('Informe seu nome com pelo menos 2 caracteres.');
      return;
    }
    if (!email.trim() || password.length < 8) {
      setError('Informe um e-mail válido e senha com pelo menos 8 caracteres.');
      return;
    }

    setLoading(true);
    try {
      await setApiBaseUrl(cleanedServer);
      if (mode === 'login') {
        await login(email.trim(), password);
      } else {
        await register(name.trim(), email.trim(), password);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao autenticar.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <View style={styles.brandBlock}>
          <Text style={styles.brandTitle}>HUB DE PLATAFORMAS</Text>
          <Text style={styles.brandSub}>
            Centralize atalhos, categorias e navegação integrada no mesmo ambiente.
          </Text>
        </View>

        <View style={styles.card}>
          <View style={styles.segmented}>
            <TouchableOpacity
              onPress={() => {
                setMode('login');
                setError(null);
              }}
              style={[styles.segmentBtn, mode === 'login' && styles.segmentBtnActive]}
            >
              <Text style={[styles.segmentText, mode === 'login' && styles.segmentTextActive]}>
                Entrar
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                setMode('register');
                setError(null);
              }}
              style={[styles.segmentBtn, mode === 'register' && styles.segmentBtnActive]}
            >
              <Text style={[styles.segmentText, mode === 'register' && styles.segmentTextActive]}>
                Criar conta
              </Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.label}>Servidor do Hub (API URL)</Text>
          <TextInput
            value={serverUrl}
            onChangeText={setServerUrl}
            placeholder="https://hub.seu-servidor.com.br"
            placeholderTextColor={COLORS.textSubtle}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            style={styles.input}
          />

          {mode === 'register' && (
            <>
              <Text style={styles.label}>Nome</Text>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="Seu nome"
                placeholderTextColor={COLORS.textSubtle}
                style={styles.input}
              />
            </>
          )}

          <Text style={styles.label}>E-mail</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="nome@empresa.com.br"
            placeholderTextColor={COLORS.textSubtle}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            style={styles.input}
          />

          <Text style={styles.label}>Senha</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder="Mínimo 8 caracteres"
            placeholderTextColor={COLORS.textSubtle}
            secureTextEntry
            style={styles.input}
          />

          {error && (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          )}

          <TouchableOpacity onPress={handleSubmit} disabled={loading} style={styles.submitBtn}>
            {loading ? (
              <ActivityIndicator color={COLORS.black} />
            ) : (
              <Text style={styles.submitText}>
                {mode === 'login' ? 'Entrar no Hub' : 'Criar conta'}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  container: { flexGrow: 1, justifyContent: 'center', padding: 20, gap: 24 },
  brandBlock: { gap: 8 },
  brandTitle: { color: COLORS.white, fontSize: 22, fontWeight: '700', letterSpacing: -0.3 },
  brandSub: { color: COLORS.textMuted, fontSize: 13, lineHeight: 19 },
  card: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 20,
    gap: 10,
  },
  segmented: {
    flexDirection: 'row',
    backgroundColor: COLORS.bg,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 4,
    marginBottom: 4,
  },
  segmentBtn: { flex: 1, paddingVertical: 9, borderRadius: 7, alignItems: 'center' },
  segmentBtnActive: { backgroundColor: COLORS.white },
  segmentText: { color: COLORS.textMuted, fontSize: 12, fontWeight: '600' },
  segmentTextActive: { color: COLORS.black },
  label: { color: COLORS.textMuted, fontSize: 12, fontWeight: '600', marginTop: 4 },
  input: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    color: COLORS.text,
    fontSize: 14,
  },
  errorBox: {
    backgroundColor: COLORS.dangerBg,
    borderWidth: 1,
    borderColor: COLORS.danger,
    borderRadius: 10,
    padding: 12,
    marginTop: 4,
  },
  errorText: { color: COLORS.danger, fontSize: 12, lineHeight: 17 },
  submitBtn: {
    backgroundColor: COLORS.white,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 8,
  },
  submitText: { color: COLORS.black, fontSize: 14, fontWeight: '700' },
});
