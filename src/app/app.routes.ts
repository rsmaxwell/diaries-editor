import { RouterModule, Routes } from '@angular/router';
import { DiariesComponent } from './diaries/diaries.component';
import { DiaryComponent } from './diary/diary.component';
import { SigninComponent } from './user/signin/signin.component';
import { RegisterComponent } from './user/register/register.component';
import { AuthGuard } from './auth.guard';
import { preventNavigationDuringSignOut } from './user/signout/sign-out-navigation.guard';
import { confirmLeavingUnsavedEdits } from './user/signout/unsaved-edits.guard';
import { StartupRedirectComponent } from './utilities/startupRedirect';
import { FragmentComponent } from './fragment/fragment.component';
import { AccountComponent } from './user/account/account.component';
import { UsersComponent } from './user/users/users.component';
import { AdminGuard } from './admin.guard';

exports: [ RouterModule ]

export const routes: Routes = [
    { path: '', component: StartupRedirectComponent },
    { path: 'register', component: RegisterComponent },
    { path: 'signin', component: SigninComponent },
    // 0086-FEAT
    { path: 'account', component: AccountComponent, canActivate: [AuthGuard], canDeactivate: [preventNavigationDuringSignOut] },
    { path: 'users', component: UsersComponent, canActivate: [AdminGuard], canDeactivate: [preventNavigationDuringSignOut] },
    { path: 'diaries', component: DiariesComponent, canActivate: [AuthGuard], canDeactivate: [preventNavigationDuringSignOut] },
    { path: 'diary/:diaryId', component: DiaryComponent, canActivate: [AuthGuard], canDeactivate: [preventNavigationDuringSignOut, confirmLeavingUnsavedEdits] },
    { path: 'diary/:diaryId/:pageId', component: FragmentComponent, canActivate: [AuthGuard], canDeactivate: [preventNavigationDuringSignOut, confirmLeavingUnsavedEdits] },
    { path: 'diary/:diaryId/:pageId/:fragmentId', component: FragmentComponent, canActivate: [AuthGuard], canDeactivate: [preventNavigationDuringSignOut, confirmLeavingUnsavedEdits] },
    // 0083-DEF: an unknown address goes to the start page rather than leaving a blank page.
    { path: '**', redirectTo: '' },
];
