export interface ClientUploadResult {
  success: boolean;
  url?: string;
  name?: string;
  type?: 'image' | 'pdf' | 'file';
  error?: string;
}

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10MB

async function safeParseJsonResponse(res: Response): Promise<{ ok: boolean; data: any; rawText: string }> {
  const rawText = await res.text().catch(() => '');
  if (!rawText) {
    return { ok: false, data: null, rawText: '' };
  }
  try {
    return { ok: true, data: JSON.parse(rawText), rawText };
  } catch {
    return { ok: false, data: null, rawText };
  }
}

/**
 * Faz upload de ficheiro usando primeiro assinatura direta para o Cloudinary (evita timeout/520 no proxy)
 * com fallback seguro para POST /api/upload e leitura tolerante a respostas HTML de gateway.
 */
export async function uploadFileWithFallback(file: File): Promise<ClientUploadResult> {
  if (!file) {
    return { success: false, error: 'Nenhum ficheiro selecionado.' };
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    return { success: false, error: 'O ficheiro excede o limite máximo de 10 MB.' };
  }

  // 1. Upload direto navegador -> Cloudinary (via assinatura leve GET /api/upload)
  try {
    const sigRes = await fetch(`/api/upload?_t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
    });

    if (sigRes.ok) {
      const parsedSig = await safeParseJsonResponse(sigRes);
      const sigData = parsedSig.data;

      if (sigData?.success && sigData?.cloudName && sigData?.apiKey && sigData?.timestamp && sigData?.signature) {
        const directForm = new FormData();
        directForm.append('file', file);
        directForm.append('api_key', String(sigData.apiKey));
        directForm.append('timestamp', String(sigData.timestamp));
        directForm.append('signature', String(sigData.signature));

        const cloudRes = await fetch(
          `https://api.cloudinary.com/v1_1/${sigData.cloudName}/auto/upload`,
          {
            method: 'POST',
            body: directForm,
          }
        );

        const parsedCloud = await safeParseJsonResponse(cloudRes);
        const cloudUrl = parsedCloud.data?.secure_url || parsedCloud.data?.url;
        if (cloudRes.ok && cloudUrl) {
          const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
          return {
            success: true,
            url: cloudUrl,
            name: file.name,
            type: file.type.startsWith('image/') ? 'image' : isPdf ? 'pdf' : 'file',
          };
        }
      }
    }
  } catch {
    // Segue para fallback servidor
  }

  // 2. Fallback servidor (POST /api/upload) com parser seguro contra páginas HTML (520/502/504)
  try {
    const formData = new FormData();
    formData.append('file', file);

    const response = await fetch('/api/upload', {
      method: 'POST',
      body: formData,
    });

    const parsed = await safeParseJsonResponse(response);
    if (parsed.ok && parsed.data) {
      if (response.ok && parsed.data.success && parsed.data.url) {
        return {
          success: true,
          url: parsed.data.url,
          name: parsed.data.name || file.name,
          type: parsed.data.type || 'image',
        };
      }
      return {
        success: false,
        error: parsed.data.error || `Falha no servidor ao enviar ficheiro (HTTP ${response.status}).`,
      };
    }

    return {
      success: false,
      error: `O servidor devolveu uma resposta inválida (HTTP ${response.status}). Tente uma imagem mais leve ou aguarde alguns segundos.`,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Erro de ligação durante o upload do ficheiro.',
    };
  }
}
