import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Audio } from 'expo-av';
import { AppCard, Badge, EmptyState, PrimaryButton } from '../src/components/ui';
import { palette, spacing, typography } from '../src/lib/theme';

/**
 * Screen 14 — Sermon player. Streams audio from the platform's media
 * endpoint (only published sermons are publicly streamable). Uses expo-av
 * with a simple play/pause + position bar.
 */
export default function SermonPlayer() {
  const params = useLocalSearchParams<{ id: string; title: string; speaker: string; scripture: string; audioUrl: string }>();
  const soundRef = useRef<Audio.Sound | null>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>(params.audioUrl ? 'loading' : 'idle');

  useEffect(() => {
    return () => {
      void soundRef.current?.unloadAsync();
    };
  }, []);

  async function toggle() {
    if (!params.audioUrl) return;
    try {
      if (!soundRef.current) {
        setStatus('loading');
        await Audio.setAudioModeAsync({ playsInSilentModeIOS: true });
        const { sound } = await Audio.Sound.createAsync(
          { uri: params.audioUrl },
          { shouldPlay: true },
          (playback) => {
            if (!playback.isLoaded) {
              setPlaying(false);
              return;
            }
            setPlaying(playback.isPlaying);
            setPosition(playback.positionMillis ?? 0);
            setDuration(playback.durationMillis ?? 0);
          },
        );
        soundRef.current = sound;
        setStatus('ready');
      } else if (playing) {
        await soundRef.current.pauseAsync();
      } else {
        await soundRef.current.playAsync();
      }
    } catch {
      setStatus('error');
    }
  }

  const fmt = (ms: number) => {
    const total = Math.floor(ms / 1000);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.art}>
        <Text style={styles.artGlyph}>♪</Text>
      </View>
      <Text style={styles.title}>{params.title}</Text>
      <Text style={typography.small}>
        {[params.speaker, params.scripture].filter(Boolean).join(' · ') || 'Published sermon'}
      </Text>

      {status === 'error' ? (
        <EmptyState text="Playback failed — check your connection and try again." />
      ) : !params.audioUrl ? (
        <EmptyState text="This sermon has no audio attached." />
      ) : (
        <View style={{ width: '100%', gap: spacing.md, marginTop: spacing.xl }}>
          <View style={styles.barTrack}>
            <View style={[styles.barFill, { width: duration > 0 ? `${(position / duration) * 100}%` : '0%' }]} />
          </View>
          <View style={styles.timeRow}>
            <Text style={typography.small}>{fmt(position)}</Text>
            <Text style={typography.small}>{fmt(duration)}</Text>
          </View>
          <Pressable onPress={toggle} style={styles.playButton}>
            {status === 'loading' ? (
              <ActivityIndicator color={palette.navy} />
            ) : (
              <Text style={styles.playGlyph}>{playing ? '❚❚' : '▶'}</Text>
            )}
          </Pressable>
        </View>
      )}

      <AppCard style={{ width: '100%', marginTop: spacing.xl }}>
        <Badge text="Published sermon" tone="success" />
        <Text style={typography.small}>
          Audio is streamed from your church's archive. Only sermons your church has published are available here.
        </Text>
      </AppCard>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: palette.bg, padding: spacing.xl, alignItems: 'center' },
  art: {
    width: 160,
    height: 160,
    borderRadius: 20,
    backgroundColor: palette.navy,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.lg,
  },
  artGlyph: { fontSize: 56, color: palette.gold },
  title: { fontSize: 20, fontWeight: '800', color: palette.text, marginTop: spacing.lg, textAlign: 'center' },
  barTrack: { height: 6, borderRadius: 3, backgroundColor: palette.greyLight, width: '100%', overflow: 'hidden' },
  barFill: { height: 6, backgroundColor: palette.gold },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between', width: '100%' },
  playButton: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: palette.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playGlyph: { fontSize: 26, color: palette.navy, fontWeight: '800' },
});
