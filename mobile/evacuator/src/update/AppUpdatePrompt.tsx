import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { colors } from '../theme';
import {
    checkForUpdate,
    dismissUpdate,
    downloadApk,
    installApk,
    UpdateInfo,
} from './appUpdate';

export default function AppUpdatePrompt() {
    const [info, setInfo] = useState<UpdateInfo | null>(null);
    const [progress, setProgress] = useState<number | null>(null);
    const [error, setError] = useState('');
    const busyRef = useRef(false);

    const runCheck = useCallback(async () => {
        if (busyRef.current) return;
        busyRef.current = true;
        try {
            const result = await checkForUpdate();
            if (result) {
                setError('');
                setInfo(result);
            }
        } finally {
            busyRef.current = false;
        }
    }, []);

    useEffect(() => {
        void runCheck();
    }, [runCheck]);

    const onLater = useCallback(() => {
        if (info) void dismissUpdate(info.version);
        setInfo(null);
    }, [info]);

    const onUpdate = useCallback(async () => {
        if (!info || progress !== null) return;
        setError('');
        setProgress(0);
        try {
            const uri = await downloadApk(info.url, info.version, setProgress);
            setProgress(null);
            await installApk(uri);
        } catch {
            setProgress(null);
            setError('Не удалось скачать обновление. Проверьте соединение и попробуйте ещё раз.');
        }
    }, [info, progress]);

    if (!info) return null;
    const force = info.kind === 'force';
    const downloading = progress !== null;

    return (
        <Modal visible transparent animationType="fade" onRequestClose={force ? undefined : onLater}>
            <View style={styles.backdrop}>
                <View style={styles.card}>
                    <Text style={styles.title}>{force ? 'Требуется обновление' : 'Доступно обновление'}</Text>
                    <Text style={styles.subtitle}>
                        Версия {info.version}{info.notes ? ` — ${info.notes}` : ''}
                    </Text>
                    {downloading ? (
                        <View style={{ marginTop: 16 }}>
                            <View style={styles.barBg}>
                                <View style={[styles.barFill, { width: `${Math.round(progress * 100)}%` }]} />
                            </View>
                            <Text style={styles.barText}>Загрузка… {Math.round(progress * 100)}%</Text>
                        </View>
                    ) : null}
                    {error ? <Text style={styles.error}>{error}</Text> : null}
                    <View style={styles.actions}>
                        {!force ? (
                            <TouchableOpacity onPress={onLater} disabled={downloading} style={styles.laterBtn}>
                                <Text style={styles.laterText}>Позже</Text>
                            </TouchableOpacity>
                        ) : null}
                        <TouchableOpacity onPress={() => void onUpdate()} disabled={downloading} style={styles.updateBtn}>
                            <Text style={styles.updateText}>{downloading ? 'Загрузка…' : 'Обновить'}</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.4)', paddingHorizontal: 24 },
    card: {
        width: '100%', maxWidth: 380, borderRadius: 16, padding: 20,
        backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line,
    },
    title: { fontSize: 18, fontWeight: '700', color: colors.ink },
    subtitle: { marginTop: 4, fontSize: 14, color: colors.muted },
    barBg: { height: 8, borderRadius: 4, backgroundColor: colors.lineSoft, overflow: 'hidden' },
    barFill: { height: 8, borderRadius: 4, backgroundColor: colors.brand },
    barText: { marginTop: 6, fontSize: 12, color: colors.muted },
    error: { marginTop: 12, fontSize: 13, color: colors.danger },
    actions: { marginTop: 20, flexDirection: 'row', justifyContent: 'flex-end', gap: 12 },
    laterBtn: { paddingHorizontal: 16, paddingVertical: 10 },
    laterText: { fontSize: 14, fontWeight: '600', color: colors.muted },
    updateBtn: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20, backgroundColor: colors.brand },
    updateText: { fontSize: 14, fontWeight: '700', color: colors.white },
});
