import { useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

/**
 * Disguise mode's front door: a real, working calculator with nothing on it
 * that says RESQ. Typing the safety PIN and pressing "=" opens the app; any
 * other sum just calculates. Colours and layout follow a stock phone
 * calculator so it doesn't draw a second look.
 */

type Op = '+' | '−' | '×' | '÷';

const KEYS: string[][] = [
  ['C', '±', '%', '÷'],
  ['7', '8', '9', '×'],
  ['4', '5', '6', '−'],
  ['1', '2', '3', '+'],
  ['0', '.', '⌫', '='],
];

function compute(a: number, b: number, op: Op): number {
  switch (op) {
    case '+':
      return a + b;
    case '−':
      return a - b;
    case '×':
      return a * b;
    case '÷':
      return b === 0 ? NaN : a / b;
  }
}

function format(n: number): string {
  if (!Number.isFinite(n)) return 'Error';
  const s = Number(n.toPrecision(12)).toString();
  return s.length > 14 ? n.toExponential(6) : s;
}

export function DisguiseCalculator({ pin, onUnlock }: { pin?: string; onUnlock: () => void }) {
  const { width } = useWindowDimensions();
  const [display, setDisplay] = useState('0');
  const [acc, setAcc] = useState<number | null>(null);
  const [op, setOp] = useState<Op | null>(null);
  const [fresh, setFresh] = useState(true);
  // Digits typed since the last operator/equals — what's compared to the PIN.
  const [entry, setEntry] = useState('');

  const keySize = Math.min(84, (Math.min(width, 480) - 16 * 5) / 4);

  const reset = () => {
    setDisplay('0');
    setAcc(null);
    setOp(null);
    setFresh(true);
    setEntry('');
  };

  const press = (k: string) => {
    if (/^\d$/.test(k)) {
      setDisplay(fresh || display === '0' ? k : display.length < 14 ? display + k : display);
      setFresh(false);
      setEntry(entry + k);
      return;
    }
    switch (k) {
      case '.':
        if (fresh) setDisplay('0.');
        else if (!display.includes('.')) setDisplay(display + '.');
        setFresh(false);
        setEntry('');
        return;
      case 'C':
        reset();
        return;
      case '⌫':
        if (!fresh) setDisplay(display.length > 1 ? display.slice(0, -1) : '0');
        setEntry(entry.slice(0, -1));
        return;
      case '±':
        setDisplay(display.startsWith('-') ? display.slice(1) : display === '0' ? '0' : '-' + display);
        setEntry('');
        return;
      case '%':
        setDisplay(format(parseFloat(display) / 100));
        setFresh(true);
        setEntry('');
        return;
      case '=': {
        if (!op && pin && entry === pin) {
          reset();
          onUnlock();
          return;
        }
        if (op && acc !== null) setDisplay(format(compute(acc, parseFloat(display), op)));
        setAcc(null);
        setOp(null);
        setFresh(true);
        setEntry('');
        return;
      }
      default: {
        const next = k as Op;
        const current = parseFloat(display);
        if (op && acc !== null && !fresh) {
          const result = compute(acc, current, op);
          setDisplay(format(result));
          setAcc(result);
        } else {
          setAcc(current);
        }
        setOp(next);
        setFresh(true);
        setEntry('');
      }
    }
  };

  return (
    <View style={styles.bg}>
      <SafeAreaView style={styles.safe}>
        <View style={styles.screen}>
          <Text style={styles.expr} numberOfLines={1}>
            {acc !== null && op ? `${format(acc)} ${op}` : ' '}
          </Text>
          <Text style={styles.display} numberOfLines={1} adjustsFontSizeToFit>
            {display}
          </Text>
        </View>
        <View style={styles.pad}>
          {KEYS.map((row) => (
            <View key={row.join('')} style={styles.row}>
              {row.map((k) => {
                const isOp = ['÷', '×', '−', '+', '='].includes(k);
                const isFn = ['C', '±', '%'].includes(k);
                return (
                  <Pressable
                    key={k}
                    onPress={() => press(k)}
                    style={({ pressed }) => [
                      styles.key,
                      {
                        width: keySize,
                        height: keySize,
                        borderRadius: keySize / 2,
                        backgroundColor: isOp ? '#F29900' : isFn ? '#5F6368' : '#303134',
                        opacity: pressed ? 0.7 : 1,
                      },
                    ]}>
                    <Text style={[styles.keyText, { fontSize: keySize * 0.38 }]}>{k}</Text>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  bg: { flex: 1, backgroundColor: '#000000' },
  safe: { flex: 1, justifyContent: 'flex-end' },
  screen: { paddingHorizontal: 24, paddingBottom: 16, alignItems: 'flex-end' },
  expr: { color: '#9AA0A6', fontSize: 22 },
  display: { color: '#FFFFFF', fontSize: 72, fontWeight: '300' },
  pad: { gap: 16, padding: 16, alignItems: 'center' },
  row: { flexDirection: 'row', gap: 16 },
  key: { alignItems: 'center', justifyContent: 'center' },
  keyText: { color: '#FFFFFF', fontWeight: '500' },
});
