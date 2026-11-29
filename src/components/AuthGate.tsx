import React, { useEffect, useState } from 'react';
import {
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  LogOut,
  ShieldCheck,
  Sprout,
  UserPlus,
  XCircle,
} from 'lucide-react';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  MANAGER_EMAIL,
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  isManagerEmail,
} from '../firebase';
import type { AccessRequest, UserFarmRole } from '../types/agro';

interface AuthGateProps {
  user: User | null;
  authReady: boolean;
  accessRecord: AccessRequest | null;
  accessLoading: boolean;
}

const ROLE_OPTIONS: UserFarmRole[] = [
  'Engenheiro Agrônomo',
  'Operador de Máquinas',
  'Almoxarife',
  'Consultor',
  'Gestor',
];

export const AuthGate: React.FC<AuthGateProps> = ({
  user,
  authReady,
  accessRecord,
  accessLoading,
}) => {
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Registration / resubmission form fields
  const [fullName, setFullName] = useState('');
  const [requestedRole, setRequestedRole] = useState<UserFarmRole>('Engenheiro Agrônomo');
  const [phone, setPhone] = useState('');
  const [justification, setJustification] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [editingRejected, setEditingRejected] = useState(false);

  const [authErrorCode, setAuthErrorCode] = useState<string | null>(null);

  const mapAuthError = (err: unknown): { code: string; message: string } => {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return { code, message: 'Login cancelado antes da conclusão.' };
    }
    if (code === 'auth/unauthorized-domain') {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'este domínio';
      return {
        code,
        message: `O domínio "${host}" ainda não está autorizado no Firebase Authentication do projeto ${firebaseConfig.projectId}. Adicione-o em Authentication > Configurações > Domínios autorizados.`,
      };
    }
    if (code === 'auth/popup-blocked') {
      return {
        code,
        message: 'O navegador bloqueou a janela de login do Google. Libere os pop-ups para este site ou use o login por redirecionamento abaixo.',
      };
    }
    if (code === 'auth/operation-not-allowed') {
      return {
        code,
        message: `O provedor Google não está habilitado no Firebase Authentication do projeto ${firebaseConfig.projectId}.`,
      };
    }
    if (code === 'auth/network-request-failed') {
      return {
        code,
        message: 'Falha de rede ao comunicar com os servidores do Google/Firebase. Verifique sua conexão.',
      };
    }
    return {
      code,
      message: `Não foi possível autenticar com o Google${code ? ` (${code})` : ''}. Tente novamente.`,
    };
  };

  useEffect(() => {
    if (user && !fullName) {
      setFullName(user.displayName || user.email?.split('@')[0] || '');
    }
  }, [user, fullName]);

  useEffect(() => {
    if (accessRecord) {
      setFullName(accessRecord.fullName || '');
      setRequestedRole(accessRecord.requestedRole || 'Engenheiro Agrônomo');
      setPhone(accessRecord.phone || '');
      setJustification(accessRecord.justification || '');
    }
  }, [accessRecord]);

  useEffect(() => {
    getRedirectResult(auth).catch((err: unknown) => {
      const mapped = mapAuthError(err);
      setAuthErrorCode(mapped.code);
      setAuthError(mapped.message);
    });
  }, []);

  const handleGoogleSignIn = async () => {
    try {
      setSigningIn(true);
      setAuthError(null);
      setAuthErrorCode(null);
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const mapped = mapAuthError(err);
      setAuthErrorCode(mapped.code);
      setAuthError(mapped.message);
    } finally {
      setSigningIn(false);
    }
  };

  const handleGoogleRedirectSignIn = async () => {
    try {
      setSigningIn(true);
      setAuthError(null);
      setAuthErrorCode(null);
      await signInWithRedirect(auth, googleProvider);
    } catch (err: unknown) {
      const mapped = mapAuthError(err);
      setAuthErrorCode(mapped.code);
      setAuthError(mapped.message);
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    setAuthError(null);
    setFormError(null);
    setEditingRejected(false);
    await signOut(auth);
  };

  const handleSubmitRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !user.email) return;

    const cleanName = fullName.trim().slice(0, 120);
    const cleanPhone = phone.trim().slice(0, 40);
    const cleanJustification = justification.trim().slice(0, 400);

    if (cleanName.length < 2) {
      setFormError('Informe seu nome completo (mínimo 2 caracteres).');
      return;
    }

    try {
      setSubmitting(true);
      setFormError(null);
      const path = `accessRequests/${user.uid}`;
      const docRef = doc(db, 'accessRequests', user.uid);

      if (accessRecord && accessRecord.status === 'rejected') {
        await updateDoc(docRef, {
          fullName: cleanName,
          requestedRole,
          phone: cleanPhone,
          justification: cleanJustification,
          status: 'pending',
          approvedRole: 'Pendente',
          rejectionReason: '',
          updatedAt: serverTimestamp(),
        }).catch((err) => handleFirestoreError(err, OperationType.UPDATE, path));
        setEditingRejected(false);
      } else {
        await setDoc(docRef, {
          uid: user.uid,
          email: user.email,
          fullName: cleanName,
          requestedRole,
          approvedRole: 'Pendente',
          phone: cleanPhone,
          justification: cleanJustification,
          status: 'pending',
          rejectionReason: '',
          reviewedBy: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch((err) => handleFirestoreError(err, OperationType.CREATE, path));
      }
    } catch (err) {
      setFormError(
        err instanceof Error && !err.message.startsWith('{')
          ? err.message
          : 'Erro ao enviar solicitação de acesso.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (!authReady || (user && accessLoading)) {
    return (
      <div className="min-h-screen bg-[#F6F7F4] flex items-center justify-center p-6">
        <div className="bg-white border border-neutral-200 rounded-xl p-8 w-full max-w-md text-center shadow-sm">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto mb-3 animate-pulse">
            <Sprout className="w-5 h-5" />
          </div>
          <p className="text-sm font-medium text-neutral-900">OperaçãoSafra</p>
          <p className="text-xs text-neutral-500 mt-1">
            Verificando credenciais e permissões de acesso...
          </p>
        </div>
      </div>
    );
  }

  // Case 1: Not signed in yet -> Login / Cadastro tabs with Google Authentication
  if (!user) {
    return (
      <div className="min-h-screen bg-[#F6F7F4] flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md bg-white border border-neutral-200 rounded-2xl shadow-sm overflow-hidden">
          <div className="px-6 pt-6 pb-5 border-b border-neutral-200">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0">
                <Sprout className="w-5 h-5" />
              </div>
              <div>
                <h1 className="font-display text-lg font-bold tracking-tight text-neutral-900">
                  OperaçãoSafra
                </h1>
                <p className="text-xs text-neutral-500">
                  Gestão Agrícola Integrada & Controle de Acesso
                </p>
              </div>
            </div>

            {/* Mode Switcher: Login vs Cadastro */}
            <div className="mt-5 grid grid-cols-2 gap-1 p-1 bg-neutral-100 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setAuthTab('login');
                  setAuthError(null);
                }}
                className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  authTab === 'login'
                    ? 'bg-white text-neutral-900 shadow-xs'
                    : 'text-neutral-600 hover:text-neutral-900'
                }`}
              >
                Entrar
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('register');
                  setAuthError(null);
                }}
                className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  authTab === 'register'
                    ? 'bg-white text-neutral-900 shadow-xs'
                    : 'text-neutral-600 hover:text-neutral-900'
                }`}
              >
                Solicitar Cadastro
              </button>
            </div>
          </div>

          <div className="p-6 space-y-5">
            {authTab === 'login' ? (
              <div className="space-y-2">
                <h2 className="text-sm font-semibold text-neutral-900">
                  Acesse sua conta autorizada
                </h2>
                <p className="text-xs text-neutral-600 leading-relaxed">
                  Entre com sua conta Google. O gestor principal já possui acesso liberado;
                  novos usuários são direcionados automaticamente para completar o cadastro.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <h2 className="text-sm font-semibold text-neutral-900 flex items-center gap-1.5">
                  <UserPlus className="w-4 h-4 text-emerald-700" />
                  Cadastro de Novo Usuário
                </h2>
                <p className="text-xs text-neutral-600 leading-relaxed">
                  1. Valide seu e-mail clicando abaixo no Google.
                  <br />
                  2. Preencha seu nome e função na fazenda.
                  <br />
                  3. Aguarde a aprovação do gestor para liberar o acesso.
                </p>
              </div>
            )}

            {authError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 space-y-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{authError}</span>
                </div>
                {authErrorCode === 'auth/unauthorized-domain' && (
                  <a
                    href={`https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 font-medium text-red-900 underline underline-offset-2 hover:text-red-700 pl-6"
                  >
                    Abrir Domínios Autorizados no Firebase Console
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                {authErrorCode === 'auth/popup-blocked' && (
                  <div className="pl-6">
                    <button
                      type="button"
                      onClick={() => void handleGoogleRedirectSignIn()}
                      className="font-medium text-red-900 underline underline-offset-2 hover:text-red-700 cursor-pointer"
                    >
                      Entrar por redirecionamento
                    </button>
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleGoogleSignIn()}
              disabled={signingIn}
              className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              {signingIn
                ? 'Conectando...'
                : authTab === 'login'
                ? 'Entrar com Google'
                : 'Continuar Cadastro com Google'}
            </button>

            <div className="pt-4 border-t border-neutral-100 text-[11px] text-neutral-500 space-y-1">
              <p>
                Gestor responsável:{' '}
                <span className="font-mono text-neutral-700">{MANAGER_EMAIL}</span>
              </p>
              <p>
                Novas solicitações ficam pendentes até aceite explícito do gestor no painel de
                acessos.
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Case 2: Signed in, NOT manager, and either no registration yet OR editing after rejection
  if (!accessRecord || (accessRecord.status === 'rejected' && editingRejected)) {
    return (
      <div className="min-h-screen bg-[#F6F7F4] flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-lg bg-white border border-neutral-200 rounded-2xl shadow-sm overflow-hidden">
          <div className="px-6 py-5 border-b border-neutral-200 flex items-center justify-between gap-4">
            <div>
              <h1 className="text-base font-semibold text-neutral-900">
                {editingRejected
                  ? 'Atualizar Solicitação de Acesso'
                  : 'Complete seu Cadastro no OperaçãoSafra'}
              </h1>
              <p className="text-xs text-neutral-500 mt-0.5">
                Conta validada: <span className="font-mono text-neutral-700">{user.email}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-neutral-600 hover:text-neutral-900 border border-neutral-300 rounded-lg cursor-pointer shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sair
            </button>
          </div>

          <form onSubmit={handleSubmitRegistration} className="p-6 space-y-4">
            {formError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                {formError}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                Nome Completo
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Ex.: João Pedro Almeida"
                className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                  Função Pretendida
                </label>
                <select
                  value={requestedRole}
                  onChange={(e) => setRequestedRole(e.target.value as UserFarmRole)}
                  className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                >
                  {ROLE_OPTIONS.map((role) => (
                    <option key={role} value={role}>
                      {role}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                  Telefone / WhatsApp
                </label>
                <input
                  type="text"
                  maxLength={40}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="(66) 99999-0000"
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                Área de Atuação / Justificativa de Acesso
              </label>
              <textarea
                rows={3}
                maxLength={400}
                value={justification}
                onChange={(e) => setJustification(e.target.value)}
                placeholder="Ex.: Operação de pulverização nos talhões norte e controle de aplicações."
                className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600 resize-none"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              {editingRejected && (
                <button
                  type="button"
                  onClick={() => setEditingRejected(false)}
                  className="px-4 py-2 text-xs font-medium text-neutral-700 border border-neutral-300 rounded-lg hover:bg-neutral-50 cursor-pointer"
                >
                  Cancelar
                </button>
              )}
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg cursor-pointer"
              >
                {submitting ? 'Enviando...' : 'Enviar Cadastro para Aprovação'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // Case 3: Pending Manager Approval
  if (accessRecord.status === 'pending') {
    return (
      <div className="min-h-screen bg-[#F6F7F4] flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md bg-white border border-neutral-200 rounded-2xl shadow-sm p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
            <Clock className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-base font-semibold text-neutral-900">
              Cadastro Aguardando Aprovação do Gestor
            </h1>
            <p className="text-xs text-neutral-600 mt-1.5 leading-relaxed">
              Sua solicitação foi enviada para{' '}
              <span className="font-mono text-neutral-800">{MANAGER_EMAIL}</span>. Assim que o
              gestor aceitar o acesso, esta tela será liberada automaticamente.
            </p>
          </div>

          <div className="bg-neutral-50 border border-neutral-200 rounded-xl p-4 text-left text-xs space-y-1.5">
            <div className="flex justify-between gap-2">
              <span className="text-neutral-500">Solicitante:</span>
              <span className="font-medium text-neutral-900">{accessRecord.fullName}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-neutral-500">E-mail:</span>
              <span className="font-mono text-neutral-800">{accessRecord.email}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-neutral-500">Função solicitada:</span>
              <span className="font-medium text-neutral-900">{accessRecord.requestedRole}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-neutral-500">Status:</span>
              <span className="font-semibold text-amber-700">Pendente de Análise</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-neutral-700 border border-neutral-300 rounded-lg hover:bg-neutral-50 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sair / Trocar Conta
          </button>
        </div>
      </div>
    );
  }

  // Case 4: Rejected by Manager
  if (accessRecord.status === 'rejected') {
    return (
      <div className="min-h-screen bg-[#F6F7F4] flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md bg-white border border-neutral-200 rounded-2xl shadow-sm p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-red-50 border border-red-200 text-red-700 flex items-center justify-center mx-auto">
            <XCircle className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-base font-semibold text-neutral-900">
              Solicitação de Acesso Não Aprovada
            </h1>
            <p className="text-xs text-neutral-600 mt-1.5 leading-relaxed">
              O gestor da propriedade não autorizou este acesso no momento.
            </p>
          </div>

          {accessRecord.rejectionReason && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-left text-xs text-red-800">
              <p className="font-semibold mb-0.5">Observação do gestor:</p>
              <p>{accessRecord.rejectionReason}</p>
            </div>
          )}

          <div className="flex items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => setEditingRejected(true)}
              className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
            >
              Editar e Reenviar
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-neutral-700 border border-neutral-300 rounded-lg hover:bg-neutral-50 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sair
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
};

// Hook helper for App.tsx to manage Firebase Auth + Firestore access profile cleanly
export function useFarmAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [accessRecord, setAccessRecord] = useState<AccessRequest | null>(null);
  const [accessLoading, setAccessLoading] = useState(true);

  useEffect(() => {
    const unsub = auth.onAuthStateChanged((nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setAccessRecord(null);
        setAccessLoading(false);
      } else {
        setAccessLoading(true);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!user) return;
    const path = `accessRequests/${user.uid}`;
    const docRef = doc(db, 'accessRequests', user.uid);

    const unsub = onSnapshot(
      docRef,
      async (snap) => {
        if (snap.exists()) {
          setAccessRecord(snap.data() as AccessRequest);
          setAccessLoading(false);
          return;
        }

        // Auto-bootstrap the Gestor document if signed in with MANAGER_EMAIL
        if (isManagerEmail(user.email) && user.emailVerified && user.email) {
          try {
            await setDoc(docRef, {
              uid: user.uid,
              email: user.email,
              fullName: (user.displayName || 'Gestor da Fazenda').slice(0, 120),
              requestedRole: 'Gestor',
              approvedRole: 'Gestor',
              phone: '',
              justification: 'Gestor principal da propriedade (acesso administrativo)',
              status: 'approved',
              rejectionReason: '',
              reviewedBy: user.email,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, path);
          }
        } else {
          setAccessRecord(null);
          setAccessLoading(false);
        }
      },
      (err) => {
        setAccessLoading(false);
        handleFirestoreError(err, OperationType.GET, path);
      }
    );

    return () => unsub();
  }, [user]);

  const isGestor = Boolean(user && isManagerEmail(user.email) && user.emailVerified);
  const isApproved = Boolean(
    user &&
      user.emailVerified &&
      (isGestor || accessRecord?.status === 'approved')
  );

  return {
    user,
    authReady,
    accessRecord,
    accessLoading,
    isGestor,
    isApproved,
    statusBadgeIcon: CheckCircle2,
  };
}
