import { Injectable, Injector, computed, inject, runInInjectionContext, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Auth, authState, type User } from '@angular/fire/auth';
import {
  Firestore,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from '@angular/fire/firestore';
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  deleteUser,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
} from 'firebase/auth';
import { VaultUser } from '../models/vault.models';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly auth = inject(Auth);
  private readonly firestore = inject(Firestore);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);

  readonly currentUser = signal<User | null>(null);
  readonly vaultUser = signal<VaultUser | null>(null);
  readonly isLoading = signal(true);
  readonly isAuthenticated = computed(() => !!this.currentUser());

  constructor() {
    runInInjectionContext(this.injector, () => {
      authState(this.auth).subscribe({
        next: async (user) => {
          this.currentUser.set(user);
          if (user) {
            await this.loadVaultUser(user.uid);
          } else {
            this.vaultUser.set(null);
          }
          this.isLoading.set(false);
        },
        error: () => {
          this.isLoading.set(false);
        },
      });
    });
  }

  async signIn(email: string, password: string) {
    return this.login(email, password);
  }

  async login(email: string, password: string) {
    const cred = await signInWithEmailAndPassword(this.auth, email.trim(), password);
    this.currentUser.set(cred.user);
    await this.loadVaultUser(cred.user.uid);
    await this.router.navigate(['/dashboard']);
    return cred;
  }

  async register(email: string, password: string, fullName: string) {
    const cleanName = fullName.trim();
    const cred = await createUserWithEmailAndPassword(this.auth, email.trim(), password);

    await updateProfile(cred.user, { displayName: cleanName });
    await this.createUserDoc(cred.user, cleanName);

    try {
      await sendEmailVerification(cred.user);
    } catch {
      // Account and Firestore profile are already created; don't fail registration.
    }

    this.currentUser.set(cred.user);
    await this.loadVaultUser(cred.user.uid);
    await this.router.navigate(['/dashboard']);
    return cred;
  }

  async googleSignIn() {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    const cred = await signInWithPopup(this.auth, provider);
    const exists = await this.userDocExists(cred.user.uid);

    if (!exists) {
      await this.createUserDoc(cred.user, cred.user.displayName ?? 'User');
    }

    this.currentUser.set(cred.user);
    await this.loadVaultUser(cred.user.uid);
    await this.router.navigate(['/dashboard']);
    return cred;
  }

  async resendVerificationEmail() {
    const user = this.auth.currentUser;
    if (!user) throw new Error('Not authenticated');
    if (user.emailVerified) return;
    await sendEmailVerification(user);
  }

  async forgotPassword(email: string) {
    return sendPasswordResetEmail(this.auth, email.trim());
  }

  async changePassword(newPassword: string) {
    const user = this.auth.currentUser;
    if (!user) throw new Error('Not authenticated');
    return updatePassword(user, newPassword);
  }

  async logout() {
    await signOut(this.auth);
    this.currentUser.set(null);
    this.vaultUser.set(null);
    await this.router.navigate(['/auth/login']);
  }

  async deleteAccount() {
    const user = this.auth.currentUser;
    if (!user) throw new Error('Not authenticated');

    const uid = user.uid;

    // 1. Delete user-owned Firestore documents in safe chunks before removing Auth
    await runInInjectionContext(this.injector, async () => {
      const collectionsToClean = ['files', 'folders'];
      for (const colName of collectionsToClean) {
        const snap = await getDocs(
          query(collection(this.firestore, colName), where('userId', '==', uid)),
        );
        const docs = snap.docs;
        for (let i = 0; i < docs.length; i += 400) {
          const batch = writeBatch(this.firestore);
          for (const d of docs.slice(i, i + 400)) {
            batch.delete(d.ref);
          }
          await batch.commit();
        }
      }
      await deleteDoc(doc(this.firestore, 'users', uid));
    });

    // 2. Permanently close the Firebase Authentication account
    await deleteUser(user);

    // 3. Reset signals and navigate away
    this.currentUser.set(null);
    this.vaultUser.set(null);
    await this.router.navigate(['/auth/register']);
  }

  private async createUserDoc(user: User, fullName: string) {
    await runInInjectionContext(this.injector, async () => {
      const ref = doc(this.firestore, 'users', user.uid);
      await setDoc(ref, {
        uid: user.uid,
        fullName,
        email: user.email ?? '',
        photoURL: user.photoURL ?? '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        storageUsed: 0,
      });
    });
  }

  private async userDocExists(uid: string): Promise<boolean> {
    return runInInjectionContext(this.injector, async () => {
      const ref = doc(this.firestore, 'users', uid);
      const snap = await getDoc(ref);
      return snap.exists();
    });
  }

  private async loadVaultUser(uid: string) {
    await runInInjectionContext(this.injector, async () => {
      const ref = doc(this.firestore, 'users', uid);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        this.vaultUser.set({ id: snap.id, ...snap.data() } as unknown as VaultUser);
      } else {
        this.vaultUser.set(null);
      }
    });
  }

  async updateUserProfile(data: Partial<VaultUser>) {
    const uid = this.currentUser()?.uid;
    if (!uid) return;

    const payload: Record<string, unknown> = {
      ...data,
      updatedAt: serverTimestamp(),
    };
    delete payload['uid'];

    await runInInjectionContext(this.injector, async () => {
      const ref = doc(this.firestore, 'users', uid);
      await updateDoc(ref, payload);
    });

    this.vaultUser.update((u) => (u ? { ...u, ...data } : u));
  }
}