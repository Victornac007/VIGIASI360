import { getApps, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

function createFirestoreInstance(): Firestore {
  if (typeof window === 'undefined') {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const GMAIL_SEND_SCOPES = ['https://www.googleapis.com/auth/gmail.send'] as const;

const gmailProvider = new GoogleAuthProvider();
for (const scope of GMAIL_SEND_SCOPES) {
  gmailProvider.addScope(scope);
}
gmailProvider.setCustomParameters({ prompt: 'select_account' });

// Strictly in-memory OAuth access token cache (never stored in localStorage/sessionStorage)
let cachedGmailAccessToken: string | null = null;
let cachedGmailAccountEmail: string | null = null;
let isAuthorizingGmail = false;

onAuthStateChanged(auth, (user) => {
  if (!user && !isAuthorizingGmail) {
    cachedGmailAccessToken = null;
    cachedGmailAccountEmail = null;
  }
});

export function getCachedGmailAccessToken(): string | null {
  return cachedGmailAccessToken;
}

export function getCachedGmailAccountEmail(): string | null {
  return cachedGmailAccountEmail;
}

export function clearCachedGmailAccessToken(): void {
  cachedGmailAccessToken = null;
  cachedGmailAccountEmail = null;
}

export async function requestGmailSendToken(): Promise<{ accessToken: string; email: string }> {
  isAuthorizingGmail = true;
  try {
    const result = await signInWithPopup(auth, gmailProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('No se obtuvo permiso temporal de envío de Gmail. Intenta nuevamente.');
    }
    cachedGmailAccessToken = credential.accessToken;
    cachedGmailAccountEmail = result.user.email ?? '';
    return {
      accessToken: cachedGmailAccessToken,
      email: cachedGmailAccountEmail,
    };
  } finally {
    isAuthorizingGmail = false;
  }
}

export const ORG_ID = 'vigiaops_main' as const;

export interface StaffAuthProvisionResult {
  status: 'created' | 'already_exists' | 'provider_disabled' | 'error';
  firebaseUid?: string;
  message: string;
}

/**
 * Provisions a Firebase Email/Password account using an isolated secondary app instance
 * so the currently signed-in Admin session is never interrupted or signed out.
 */
export async function provisionStaffEmailPasswordAuth(
  email: string,
  password: string
): Promise<StaffAuthProvisionResult> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password) {
    return { status: 'error', message: 'Correo y contraseña requeridos.' };
  }
  const existingSecondary = getApps().find((a) => a.name === 'vigiaops-staff-provisioner');
  const secondaryApp = existingSecondary ?? initializeApp(firebaseConfig, 'vigiaops-staff-provisioner');
  const secondaryAuth = getAuth(secondaryApp);

  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, password);
    try {
      await sendEmailVerification(cred.user);
    } catch {
      // Verification email is optional if provider settings restrict it
    }
    const firebaseUid = cred.user.uid;
    await signOut(secondaryAuth);
    return {
      status: 'created',
      firebaseUid,
      message: 'Cuenta creada en Firebase Auth y correo de verificación enviado.',
    };
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : '';
    if (code === 'auth/email-already-in-use') {
      return {
        status: 'already_exists',
        message: 'El correo ya existe en Firebase Auth; puedes enviarle un enlace de restablecimiento.',
      };
    }
    if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
      return {
        status: 'provider_disabled',
        message:
          'Proveedor Correo/Contraseña aún no habilitado en Firebase Console. La clave quedó cifrada en la planilla.',
      };
    }
    return {
      status: 'error',
      message:
        error instanceof Error
          ? error.message
          : 'No se pudo sincronizar la cuenta con Firebase Auth.',
    };
  }
}

export async function triggerStaffPasswordResetEmail(email: string): Promise<{ ok: boolean; message: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) {
    return { ok: false, message: 'El miembro no tiene un correo corporativo asignado.' };
  }
  try {
    await sendPasswordResetEmail(auth, cleanEmail);
    return {
      ok: true,
      message: `Enlace oficial de restablecimiento enviado a ${cleanEmail}.`,
    };
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : '';
    if (code === 'auth/operation-not-allowed') {
      return {
        ok: false,
        message:
          'Activa el proveedor "Correo electrónico/contraseña" en Firebase Console (Authentication → Sign-in method) para enviar correos de recuperación.',
      };
    }
    return {
      ok: false,
      message:
        error instanceof Error
          ? `No se pudo enviar el enlace: ${error.message}`
          : 'No se pudo enviar el correo de restablecimiento.',
    };
  }
}

export async function signInWithCorporateEmailPassword(email: string, password: string): Promise<void> {
  await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}

void testConnection();
