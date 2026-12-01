'use client';

import { useState } from 'react';
import { Code2, RefreshCw } from 'lucide-react';
import {
  base64DecodeUtf8,
  base64EncodeUtf8,
  computeMd5Hex,
  computeSha256Hex,
  convertUnixTimestamp,
  decodeJwtToken,
  formatJsonText,
  generateUuidV4,
  testRegexPattern,
  urlDecodeText,
  urlEncodeText,
} from '@/lib/domainTools/devTools';
import CopyButton from './CopyButton';

type DevToolKind = 'url' | 'base64' | 'json' | 'jwt' | 'timestamp' | 'uuid' | 'hash' | 'regex';

const DEV_TOOLS: Array<{ id: DevToolKind; label: string }> = [
  { id: 'url', label: 'URL Encode / Decode' },
  { id: 'base64', label: 'Base64 Encode / Decode' },
  { id: 'json', label: 'JSON Formatter / Validator' },
  { id: 'jwt', label: 'JWT Decoder' },
  { id: 'timestamp', label: 'Unix Timestamp' },
  { id: 'uuid', label: 'UUID Generator' },
  { id: 'hash', label: 'Hash (MD5 / SHA-256)' },
  { id: 'regex', label: 'Regex Tester' },
];

export default function DeveloperToolsPanel() {
  const [kind, setKind] = useState<DevToolKind>('json');
  const [input, setInput] = useState('{"domain":"wehosthere.com","ssl":true}');
  const [output, setOutput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [regexPattern, setRegexPattern] = useState('[a-z0-9-]+\\.(com|co\\.mz)');
  const [regexFlags, setRegexFlags] = useState('gi');

  const runAction = async (mode: 'primary' | 'secondary' = 'primary') => {
    setError(null);
    try {
      switch (kind) {
        case 'url':
          setOutput(mode === 'primary' ? urlEncodeText(input) : urlDecodeText(input));
          break;
        case 'base64':
          setOutput(mode === 'primary' ? base64EncodeUtf8(input) : base64DecodeUtf8(input));
          break;
        case 'json': {
          const res = formatJsonText(input, mode === 'primary' ? 2 : 0);
          if (!res.valid) setError(res.error || 'JSON inválido.');
          else setOutput(res.formatted);
          break;
        }
        case 'jwt': {
          const res = decodeJwtToken(input);
          setOutput(JSON.stringify(res, null, 2));
          break;
        }
        case 'timestamp': {
          const res = convertUnixTimestamp(input || Math.floor(Date.now() / 1000));
          setOutput(JSON.stringify(res, null, 2));
          break;
        }
        case 'uuid': {
          const uuids = Array.from({ length: 5 }, () => generateUuidV4());
          setOutput(uuids.join('\n'));
          break;
        }
        case 'hash': {
          const md5 = computeMd5Hex(input);
          const sha256 = await computeSha256Hex(input);
          setOutput(`MD5:     ${md5}\nSHA-256: ${sha256}`);
          break;
        }
        case 'regex': {
          const res = testRegexPattern(regexPattern, regexFlags, input);
          if (!res.valid) setError(res.error || 'Regex inválida.');
          else setOutput(JSON.stringify(res.matches, null, 2));
          break;
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Erro ao processar entrada.');
      setOutput('');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <Code2 className="w-5 h-5 text-primary-600 dark:text-primary-400" />
          <h3 className="text-base font-bold text-gray-900 dark:text-white">Developer Utilities (Local &amp; Seguro)</h3>
        </div>
        <span className="text-xs text-gray-500 dark:text-slate-400">Processado 100% no seu navegador</span>
      </div>

      <div className="flex flex-wrap gap-2">
        {DEV_TOOLS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setKind(t.id);
              setError(null);
              setOutput('');
            }}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
              kind === t.id
                ? 'bg-primary-600 text-white border-primary-600'
                : 'bg-gray-50 dark:bg-slate-800 text-gray-700 dark:text-slate-300 border-gray-200 dark:border-slate-700'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {kind === 'regex' && (
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
          <input
            type="text"
            value={regexPattern}
            onChange={(e) => setRegexPattern(e.target.value)}
            placeholder="Padrão Regex"
            className="sm:col-span-3 px-3 py-2 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 font-mono text-xs"
          />
          <input
            type="text"
            value={regexFlags}
            onChange={(e) => setRegexFlags(e.target.value)}
            placeholder="Flags (gi)"
            className="px-3 py-2 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 font-mono text-xs"
          />
        </div>
      )}

      {kind !== 'uuid' && (
        <textarea
          rows={4}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Introduza aqui o texto, JSON, JWT ou timestamp..."
          className="w-full p-3 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 font-mono text-xs outline-none focus:ring-2 focus:ring-primary-500"
        />
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => runAction('primary')}
          className="px-4 py-2 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold cursor-pointer flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>
            {kind === 'url' || kind === 'base64'
              ? 'Encode'
              : kind === 'json'
                ? 'Formatar & Validar'
                : kind === 'uuid'
                  ? 'Gerar 5 UUIDs'
                  : 'Executar'}
          </span>
        </button>

        {(kind === 'url' || kind === 'base64' || kind === 'json') && (
          <button
            type="button"
            onClick={() => runAction('secondary')}
            className="px-4 py-2 rounded-xl bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 text-gray-800 dark:text-slate-200 text-xs font-bold cursor-pointer"
          >
            {kind === 'json' ? 'Minificar JSON' : 'Decode'}
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {output && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-500">Resultado</span>
            <CopyButton value={output} label="Copiar tudo" />
          </div>
          <pre className="p-3.5 rounded-xl bg-gray-900 text-emerald-300 font-mono text-xs overflow-x-auto whitespace-pre-wrap">
            {output}
          </pre>
        </div>
      )}
    </div>
  );
}
