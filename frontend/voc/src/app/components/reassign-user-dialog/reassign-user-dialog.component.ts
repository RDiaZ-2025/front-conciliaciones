import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DialogModule } from 'primeng/dialog';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import { ButtonModule } from 'primeng/button';
import { LucideIconComponent } from '../lucide-icon/lucide-icon.component';
import { TeamService } from '../../services/team.service';

export interface ReassignConfirmEvent {
  submissionId: number;
  targetType: 'requester' | 'assignee';
  stateId?: number;
  newUserId: number;
  reason: string;
}

export interface PendingStateOption {
  stateId: number;
  stageName: string;
  assignedUserId: number;
  assignedUserName: string;
  assignedUserEmail?: string;
}

interface SelectableUser {
  id: number;
  name: string;
  email: string;
  label: string;
}

@Component({
  selector: 'app-reassign-user-dialog',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    DialogModule,
    SelectModule,
    TextareaModule,
    ButtonModule,
    LucideIconComponent
  ],
  templateUrl: './reassign-user-dialog.component.html',
  styleUrl: './reassign-user-dialog.component.scss'
})
export class ReassignUserDialogComponent implements OnChanges {
  private teamService = inject(TeamService);

  @Input() visible = false;
  @Input() targetType: 'requester' | 'assignee' = 'assignee';
  @Input() item: any = null;
  @Input() saving = false;

  @Output() visibleChange = new EventEmitter<boolean>();
  @Output() confirm = new EventEmitter<ReassignConfirmEvent>();

  teams = signal<any[]>([]);
  loadingTeams = signal<boolean>(false);

  selectedTeamId = signal<number | null>(null);
  selectedSubteamId = signal<number | null>(null);
  selectedUserId = signal<number | null>(null);
  selectedStateId = signal<number | null>(null);
  reason = signal<string>('');
  validationError = signal<string>('');

  pendingStateOptions = computed<PendingStateOption[]>(() => {
    const it = this.item;
    if (!it || this.targetType !== 'assignee') return [];

    if (it.stateId) {
      return [{
        stateId: Number(it.stateId),
        stageName: it.stageName || 'Etapa en curso',
        assignedUserId: Number(it.assignedUserId || 0),
        assignedUserName: it.assignedUserName || 'Sin asignar',
        assignedUserEmail: it.assignedUserEmail || ''
      }];
    }

    if (Array.isArray(it.activePendingStates) && it.activePendingStates.length > 0) {
      return it.activePendingStates.map((st: any) => ({
        stateId: Number(st.stateId),
        stageName: st.stageName || 'Etapa en curso',
        assignedUserId: Number(st.assignedUserId || 0),
        assignedUserName: st.assignedUserName || 'Sin asignar',
        assignedUserEmail: st.assignedUserEmail || ''
      }));
    }

    return [];
  });

  selectedPendingState = computed<PendingStateOption | null>(() => {
    const options = this.pendingStateOptions();
    if (options.length === 0) return null;
    const chosenId = this.selectedStateId();
    return options.find(o => o.stateId === chosenId) || options[0];
  });

  availableSubteams = computed<any[]>(() => {
    const teamId = this.selectedTeamId();
    if (!teamId) return [];
    const team = this.teams().find(t => Number(t.id) === Number(teamId));
    if (!team || !Array.isArray(team.subteams)) return [];
    return team.subteams
      .filter((st: any) => st && st.isActive !== false)
      .sort((a: any, b: any) => (a.name || '').localeCompare(b.name || ''));
  });

  availableUsers = computed<SelectableUser[]>(() => {
    const teamId = this.selectedTeamId();
    if (!teamId) return [];
    const team = this.teams().find(t => Number(t.id) === Number(teamId));
    if (!team) return [];

    const userMap = new Map<number, SelectableUser>();
    const addUser = (u: any) => {
      if (!u || !u.id) return;
      if (u.status === 0) return;
      const id = Number(u.id);
      if (!userMap.has(id)) {
        const name = u.name || `Usuario #${id}`;
        const email = u.email || '';
        userMap.set(id, {
          id,
          name,
          email,
          label: email ? `${name} (${email})` : name
        });
      }
    };

    const subteamId = this.selectedSubteamId();
    if (subteamId) {
      const subteam = (team.subteams || []).find((st: any) => Number(st.id) === Number(subteamId));
      if (subteam) {
        if (subteam.leader) addUser(subteam.leader);
        for (const su of (subteam.subteamUsers || [])) {
          if (su?.user) addUser(su.user);
        }
      }
    } else {
      if (team.leader) addUser(team.leader);
      for (const u of (team.users || [])) {
        addUser(u);
      }
    }

    return Array.from(userMap.values()).sort((a, b) => a.name.localeCompare(b.name));
  });

  get displaySubmissionId(): number {
    return Number(this.item?.submissionId || this.item?.id || 0);
  }

  get dialogTitle(): string {
    const idLabel = this.displaySubmissionId ? ` #${this.displaySubmissionId}` : '';
    return this.targetType === 'requester'
      ? `Cambiar Solicitante · Solicitud${idLabel}`
      : `Reasignar Etapa en Curso · Solicitud${idLabel}`;
  }

  get currentUserLabel(): string {
    if (this.targetType === 'requester') {
      const name = this.item?.requesterName || 'Sin asignar';
      const email = this.item?.requesterEmail;
      return email ? `${name} (${email})` : name;
    }
    const st = this.selectedPendingState();
    if (st) {
      return st.assignedUserEmail ? `${st.assignedUserName} (${st.assignedUserEmail})` : st.assignedUserName;
    }
    return this.item?.assignedUserName || this.item?.assigneeName || 'Sin asignar';
  }

  get currentUserId(): number | null {
    if (this.targetType === 'requester') {
      return this.item?.requesterUserId ? Number(this.item.requesterUserId) : null;
    }
    const st = this.selectedPendingState();
    return st?.assignedUserId ? Number(st.assignedUserId) : null;
  }

  ngOnChanges(changes: SimpleChanges): void {
    if ((changes['visible'] && this.visible) || (this.visible && (changes['item'] || changes['targetType']))) {
      this.resetForm();
      this.ensureTeamsLoaded();
    }
  }

  private resetForm(): void {
    this.selectedTeamId.set(null);
    this.selectedSubteamId.set(null);
    this.selectedUserId.set(null);
    this.reason.set('');
    this.validationError.set('');

    const pendingOpts = this.pendingStateOptions();
    this.selectedStateId.set(pendingOpts.length > 0 ? pendingOpts[0].stateId : null);
  }

  private ensureTeamsLoaded(): void {
    if (this.teams().length > 0 || this.loadingTeams()) return;
    this.loadingTeams.set(true);
    this.teamService.getTeams().subscribe({
      next: (res) => {
        const list = res?.success && Array.isArray(res.data) ? res.data : [];
        this.teams.set([...list].sort((a, b) => (a.name || '').localeCompare(b.name || '')));
        this.loadingTeams.set(false);
      },
      error: () => {
        this.loadingTeams.set(false);
        this.validationError.set('No se pudieron cargar los equipos disponibles.');
      }
    });
  }

  onTeamChange(teamId: number | null): void {
    this.selectedTeamId.set(teamId ? Number(teamId) : null);
    this.selectedSubteamId.set(null);
    this.selectedUserId.set(null);
    this.validationError.set('');
  }

  onSubteamChange(subteamId: number | null): void {
    this.selectedSubteamId.set(subteamId ? Number(subteamId) : null);
    this.selectedUserId.set(null);
    this.validationError.set('');
  }

  onUserChange(userId: number | null): void {
    this.selectedUserId.set(userId ? Number(userId) : null);
    this.validationError.set('');
  }

  onClose(): void {
    if (this.saving) return;
    this.visibleChange.emit(false);
  }

  onSubmit(): void {
    const submissionId = this.displaySubmissionId;
    if (!submissionId) return;

    if (this.targetType === 'assignee' && !this.selectedPendingState()) {
      this.validationError.set('Esta solicitud no tiene una etapa en curso activa para reasignar.');
      return;
    }

    const teamId = this.selectedTeamId();
    if (!teamId) {
      this.validationError.set('Debes seleccionar un equipo.');
      return;
    }

    const newUserId = this.selectedUserId();
    if (!newUserId) {
      this.validationError.set('Debes seleccionar el nuevo usuario.');
      return;
    }

    if (this.currentUserId && Number(this.currentUserId) === Number(newUserId)) {
      this.validationError.set(
        this.targetType === 'requester'
          ? 'El usuario seleccionado ya es el solicitante actual.'
          : 'El usuario seleccionado ya tiene asignada esta etapa.'
      );
      return;
    }

    const cleanReason = this.reason().trim();
    if (!cleanReason) {
      this.validationError.set('Debes ingresar el motivo de la reasignación.');
      return;
    }

    this.validationError.set('');
    this.confirm.emit({
      submissionId,
      targetType: this.targetType,
      stateId: this.targetType === 'assignee' ? this.selectedPendingState()?.stateId : undefined,
      newUserId,
      reason: cleanReason
    });
  }
}
