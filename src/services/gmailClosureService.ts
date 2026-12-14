import { clearCachedGmailAccessToken } from '../firebase';

export interface GmailSendResult {
  messageId: string;
  threadId?: string;
}

export async function sendClosureEmailViaGmail(params: {
  accessToken: string;
  rawMime: string;
}): Promise<GmailSendResult> {
  const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw: params.rawMime }),
  });

  if (!response.ok) {
    let apiErrorMessage = '';
    try {
      const errJson = (await response.json()) as { error?: { message?: string } };
      apiErrorMessage = errJson?.error?.message ?? '';
    } catch {
      // Ignore JSON parsing failure on non-JSON error responses
    }

    if (response.status === 401) {
      clearCachedGmailAccessToken();
      throw new Error(
        'Tu autorización de Gmail expiró. Vuelve a conectar tu cuenta Gmail para enviar el correo.'
      );
    }
    if (response.status === 403) {
      clearCachedGmailAccessToken();
      throw new Error(
        'Falta permiso de envío en Gmail. Conecta tu cuenta Gmail aceptando el permiso de envío.'
      );
    }
    throw new Error(
      apiErrorMessage
        ? `No se pudo enviar el correo por Gmail (${response.status}): ${apiErrorMessage}`
        : `No se pudo enviar el correo por Gmail (HTTP ${response.status}).`
    );
  }

  const data = (await response.json()) as { id?: string; threadId?: string };
  return {
    messageId: data.id || `gmail-${Date.now()}`,
    threadId: data.threadId,
  };
}
