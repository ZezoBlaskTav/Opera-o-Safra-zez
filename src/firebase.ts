import { initializeApp } from 'firebase/app';
import { GoogleAuthProvider, getAuth } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { handleCloudApiRequest } from './utils/farmCloudApi';

export const MANAGER_EMAIL = 'joseluisblaskowskitavares@gmail.com';

export function isManagerEmail(email?: string | null): boolean {
  return (email || '').trim().toLowerCase() === MANAGER_EMAIL;
}

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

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
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

const STATIC_HOST_SUFFIXES = [
  '.netlify.app',
  '.web.app',
  '.firebaseapp.com',
  '.vercel.app',
  '.github.io',
  '.pages.dev',
];

function detectInitialCloudMode(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  if (STATIC_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return true;
  }
  try {
    return sessionStorage.getItem('operacaosafra_cloud_mode') === '1';
  } catch {
    return false;
  }
}

let cloudFallbackActive = detectInitialCloudMode();

function activateCloudFallback() {
  cloudFallbackActive = true;
  try {
    sessionStorage.setItem('operacaosafra_cloud_mode', '1');
  } catch {
    // Ignore storage errors
  }
}

export function isCloudFallbackActive(): boolean {
  return cloudFallbackActive;
}

export async function authorizedFetch(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url;
  const isApiPath = urlStr.startsWith('/api/');

  if (isApiPath && cloudFallbackActive) {
    return handleCloudApiRequest(db, auth, urlStr, init);
  }

  const headers = new Headers(init.headers);
  const currentUser = auth.currentUser;
  if (currentUser) {
    const token = await currentUser.getIdToken();
    headers.set('Authorization', `Bearer ${token}`);
  }

  try {
    const res = await fetch(input, {
      ...init,
      headers,
    });
    if (isApiPath) {
      const contentType = res.headers.get('content-type') || '';
      if (res.status === 404 || !contentType.includes('application/json')) {
        activateCloudFallback();
        return handleCloudApiRequest(db, auth, urlStr, init);
      }
    }
    return res;
  } catch (err) {
    if (isApiPath) {
      activateCloudFallback();
      return handleCloudApiRequest(db, auth, urlStr, init);
    }
    throw err;
  }
}
