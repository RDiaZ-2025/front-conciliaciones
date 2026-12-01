import { LucideIconComponent } from '../../components/lucide-icon/lucide-icon.component';
import { CoreDialogService } from '../../services/core-dialog.service';
import { Component, inject, OnInit, OnDestroy, signal, computed, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { forkJoin, of, firstValueFrom, Subject, Subscription } from 'rxjs';
import { toObservable } from '@angular/core/rxjs-interop';
import { filter, take, debounceTime, distinctUntilChanged, catchError } from 'rxjs/operators';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { ChipModule } from 'primeng/chip';
import { TagModule } from 'primeng/tag';
import { MenuModule } from 'primeng/menu';
import { PopoverModule, Popover } from 'primeng/popover';
import { ToastModule } from 'primeng/toast';
import { PaginatorModule } from 'primeng/paginator';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { TooltipModule } from 'primeng/tooltip';
import { BadgeModule } from 'primeng/badge';
import { DialogModule } from 'primeng/dialog';
import { RippleModule } from 'primeng/ripple';
import { DynamicDialogRef, DialogService } from 'primeng/dynamicdialog';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ProgressSpinnerModule } from 'primeng/progressspinner';
import { PageHeaderComponent } from '../../components/page-header/page-header.component';
import { ProductionService } from '../../services/production.service';
import { AuthService } from '../../services/auth.service';
import { TeamService } from '../../services/team.service';
import { CheckboxModule } from 'primeng/checkbox';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { SelectModule } from 'primeng/select';
import { MultiSelectModule } from 'primeng/multiselect';
import { InputNumberModule } from 'primeng/inputnumber';
import { FormsModule } from '@angular/forms';
import { ProductionRequest } from '../../models/common/production-request';
import { ProductionDialogComponent } from '../production_2/production-dialog/production-dialog.component';
import { ProductionDetailDialogComponent } from '../production_2/production-detail-dialog/production-detail-dialog.component';
import { StageTransitionUploadDialogComponent } from '../production_2/stage-transition-upload-dialog/stage-transition-upload-dialog.component';
import { AnsDialogComponent } from '../production_2/ans-dialog/ans-dialog.component';
import { HistoryDialog } from '../production_2/history-dialog/history-dialog.component';
import { AzureStorageService } from '../../services/azure-storage.service';
import { FilePreviewComponent } from '../../components/file-preview/file-preview.component';
import { UploadedFile } from '../../models/common/uploaded-file';
import { InSellActionDialogComponent } from '../production_2/in-sell-action-dialog/in-sell-action-dialog.component';
import { UploadDialogComponent } from '../production_2/upload-dialog/upload-dialog.component';
import { ConsecutiveDialogComponent } from '../production_2/consecutive-dialog/consecutive-dialog.component';
import { AssignImplementationDialogComponent } from '../production_2/assign-implementation-dialog/assign-implementation-dialog.component';
import { MaterialRegisterListDialogComponent } from '../production_2/material-register-list-dialog/material-register-list-dialog.component';

import { CustomerAutocompleteComponent } from '../../components/customer-autocomplete/customer-autocomplete.component';
import { RequestCardComponent } from '../../components/request-card/request-card.component';
import { ReassignUserDialogComponent, ReassignConfirmEvent } from '../../components/reassign-user-dialog/reassign-user-dialog.component';
import { DatePickerModule } from 'primeng/datepicker';

@Component({
  selector: 'app-production-beta',
  standalone: true,
  imports: [
    LucideIconComponent,
    CommonModule,
    ButtonModule,
    CardModule,
    TagModule,
    MenuModule,
    PopoverModule,
    ToastModule,
    ConfirmDialogModule,
    TooltipModule,
    BadgeModule,
    DialogModule,
    RippleModule,
    ProgressSpinnerModule,
    FilePreviewComponent,
    PageHeaderComponent,
    AnsDialogComponent,
    CheckboxModule,
    InputTextModule,
    TextareaModule,
    SelectModule,
    MultiSelectModule,
    InputNumberModule,
    DatePickerModule,
    FormsModule,
    CustomerAutocompleteComponent,
    RequestCardComponent,
    ReassignUserDialogComponent,
    PaginatorModule
  ],
  providers: [DialogService, ConfirmationService, MessageService],
  templateUrl: './production-beta.component.html',
  styleUrl: './production-beta.component.scss'
})
export class ProductionBetaComponent implements OnInit, OnDestroy {
  authService = inject(AuthService);
  productionService = inject(ProductionService);
  teamService = inject(TeamService);
  dialogService = inject(CoreDialogService);
  confirmationService = inject(ConfirmationService);
  messageService = inject(MessageService);
  azureService = inject(AzureStorageService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  canAdminForms = computed(() => {
    return this.authService.canAdminForms();
  });

  requests = signal<ProductionRequest[]>([]);
  dynamicSubmissions = signal<any[]>([]);

  // --- Filtros Integrales (Aprobaciones e Historial) ---
  filterSearch = signal<string>('');
  filterSelectedForms = signal<string[]>([]);
  filterStatus = signal<string[]>([]);
  filterPriority = signal<string[]>([]);
  filterDatePreset = signal<string>('all');
  filterDateFrom = signal<Date | null>(null);
  filterDateTo = signal<Date | null>(null);
  filterRequester = signal<string>('');
  showAdvancedFilters = signal<boolean>(false);

  filterAllUsers = signal<boolean>(false);

  // --- Modal de Confirmación de Eliminación de Solicitud (Solo Administradores) ---
  showDeleteDialog = signal<boolean>(false);
  subToDelete = signal<any>(null);
  deleteComment = signal<string>('');
  deleteError = signal<string>('');
  isDeletingSub = signal<boolean>(false);

  // --- Modal de Confirmación de Cancelación de Solicitud (Solo Dueño / Creador) ---
  showCancelDialog = signal<boolean>(false);
  subToCancel = signal<any>(null);
  cancelComment = signal<string>('');
  cancelError = signal<string>('');
  isCancellingSub = signal<boolean>(false);

  // --- Modal de Reasignación de Solicitante / Etapa en Curso (Solo Administradores) ---
  showReassignDialog = signal<boolean>(false);
  reassignTargetType = signal<'requester' | 'assignee'>('assignee');
  reassignItem = signal<any>(null);
  isReassigning = signal<boolean>(false);

  // --- Modal de Regresar Solicitud a Etapa Previa (Solo Creador de la Solicitud) ---
  showReturnStageDialog = signal<boolean>(false);
  subToReturn = signal<any>(null);
  selectedReturnStageOption: any = null;
  returnStageComment = signal<string>('');
  returnStageError = signal<string>('');
  isReturningStage = signal<boolean>(false);
  returnStageTempFiles = signal<File[]>([]);

  statusOptions = [
    { label: 'Pendientes de mi Aprobación', value: 'pending_me' },
    { label: 'En Proceso', value: 'in_progress' },
    { label: 'Aprobadas / Completadas', value: 'completed' },
    { label: 'Devueltas para Corrección', value: 'rejected' },
    { label: 'Canceladas', value: 'cancelled' },
    { label: 'Eliminadas', value: 'deleted' }
  ];

  datePresetOptions = [
    { label: 'Cualquier fecha', value: 'all' },
    { label: 'Hoy', value: 'today' },
    { label: 'Últimos 7 días', value: 'week' },
    { label: 'Este mes', value: 'month' },
    { label: 'Personalizado (Rango)', value: 'custom' }
  ];

  // --- Prioridad por Etapa (Privada por Usuario/Etapa) ---
  priorityFilterOptions = [
    { label: 'Prioridad Alta', value: 'alta' },
    { label: 'Prioridad Media', value: 'media' },
    { label: 'Prioridad Baja', value: 'baja' },
    { label: 'Sin prioridad', value: 'none' }
  ];

  priorityOptions: Array<{
    value: 'Alta' | 'Media' | 'Baja';
    label: string;
    subtitle: string;
    icon: string;
    dotColor: string;
    badgeClass: string;
  }> = [
    {
      value: 'Alta',
      label: 'Prioridad Alta',
      subtitle: 'Atención inmediata requerida',
      icon: 'alert-circle',
      dotColor: '#dc2626',
      badgeClass: 'priority-pill-alta'
    },
    {
      value: 'Media',
      label: 'Prioridad Media',
      subtitle: 'En proceso normal de gestión',
      icon: 'clock',
      dotColor: '#d97706',
      badgeClass: 'priority-pill-media'
    },
    {
      value: 'Baja',
      label: 'Prioridad Baja',
      subtitle: 'Sin urgencia programada',
      icon: 'check-circle',
      dotColor: '#2563eb',
      badgeClass: 'priority-pill-baja'
    }
  ];

  priorityPopoverTask = signal<any>(null);
  savingPriorityStateId = signal<number | null>(null);
  savingStageStatusStateId = signal<number | null>(null);

  // --- Paginación Real del Servidor ---
  approvalsPage = signal<number>(1);
  approvalsLimit = signal<number>(4);
  approvalsTotal = signal<number>(0);

  historyPage = signal<number>(1);
  historyLimit = signal<number>(8);
  historyTotal = signal<number>(0);

  allFormOptions = signal<{ label: string; value: string }[]>([]);
  knownFormNames = signal<string[]>([]);
  private searchSubject = new Subject<string>();
  private requesterSubject = new Subject<string>();
  private searchSub?: Subscription;
  private requesterSub?: Subscription;
  private queryParamsSub?: Subscription;
  private requestsLoadSub?: Subscription;
  private tasksLoadSub?: Subscription;
  private requestsSeq = 0;
  private tasksSeq = 0;

  activeFiltersCount = computed(() => {
    let count = 0;
    if ((this.filterSearch() || '').trim()) count++;
    if ((this.filterSelectedForms() || []).length > 0) count++;
    if ((this.filterStatus() || []).length > 0) count++;
    if ((this.filterPriority() || []).length > 0) count++;
    if (this.filterDatePreset() !== 'all') count++;
    if ((this.filterRequester() || '').trim()) count++;
    if (this.filterAllUsers()) count++;
    return count;
  });

  availableFormOptions = computed(() => {
    const set = new Set<string>();
    this.allFormOptions().forEach(f => set.add(f.value));
    this.knownFormNames().forEach(name => set.add(name));
    (this.pendingTasks() || []).forEach(t => { if (t?.formName) set.add(t.formName); });
    (this.dynamicSubmissions() || []).forEach(s => { if (s?.formName) set.add(s.formName); });
    return Array.from(set).sort().map(name => ({ label: name, value: name }));
  });

  private recordKnownForms(items: any[]) {
    if (!Array.isArray(items) || items.length === 0) return;
    const current = new Set(this.knownFormNames());
    let added = false;
    for (const item of items) {
      if (item?.formName && !current.has(item.formName)) {
        current.add(item.formName);
        added = true;
      }
    }
    if (added) {
      this.knownFormNames.set(Array.from(current));
    }
  }

  baseHistorySubmissions = computed(() => this.dynamicSubmissions());
  displayedPendingTasks = computed(() => this.pendingTasks());
  displayedSubmissions = computed(() => this.dynamicSubmissions());
  sortedAllSubmissions = computed(() => this.displayedSubmissions());

  onSearchInput(value: string) {
    const normalized = value || '';
    this.filterSearch.set(normalized);
    if (!normalized.trim()) {
      this.onFilterChange();
    } else {
      this.searchSubject.next(normalized);
    }
  }

  onRequesterInput(value: string) {
    const normalized = value || '';
    this.filterRequester.set(normalized);
    if (!normalized.trim()) {
      this.onFilterChange();
    } else {
      this.requesterSubject.next(normalized);
    }
  }

  onFormsFilterChange(selected: string[] | null) {
    this.filterSelectedForms.set(Array.isArray(selected) ? selected : []);
    this.onFilterChange();
  }

  onStatusFilterChange(selected: string[] | null) {
    this.filterStatus.set(Array.isArray(selected) ? selected : []);
    this.onFilterChange();
  }

  onPriorityFilterChange(selected: string[] | null) {
    this.filterPriority.set(Array.isArray(selected) ? selected : []);
    this.approvalsPage.set(1);
    this.loadPendingTasks();
  }

  onFilterChange() {
    this.approvalsPage.set(1);
    this.historyPage.set(1);
    this.loadPendingTasks();
    this.loadRequests();
  }

  clearAllFilters() {
    this.filterSearch.set('');
    this.filterSelectedForms.set([]);
    this.filterStatus.set([]);
    this.filterPriority.set([]);
    this.filterDatePreset.set('all');
    this.filterDateFrom.set(null);
    this.filterDateTo.set(null);
    this.filterRequester.set('');
    this.approvalsPage.set(1);
    this.historyPage.set(1);
    this.loadPendingTasks();
    this.loadRequests();
  }

  onDatePresetChange(preset: string) {
    this.filterDatePreset.set(preset);
    if (preset !== 'custom') {
      this.filterDateFrom.set(null);
      this.filterDateTo.set(null);
      this.onFilterChange();
    }
  }

  onApprovalsPageChange(event: any) {
    this.approvalsPage.set((event.page || 0) + 1);
    this.approvalsLimit.set(event.rows || 4);
    this.loadPendingTasks();
  }

  onHistoryPageChange(event: any) {
    this.historyPage.set((event.page || 0) + 1);
    this.historyLimit.set(event.rows || 8);
    this.loadRequests();
  }

  loadAllForms() {
    this.productionService.adminGetForms().subscribe({
      next: (forms) => {
        if (Array.isArray(forms)) {
          this.allFormOptions.set(forms.filter(f => f.isActive !== false).map(f => ({ label: f.name, value: f.name })));
        }
      },
      error: () => {
        this.productionService.getInitialForm().subscribe({
          next: (forms) => {
            const list = Array.isArray(forms) ? forms : (forms ? [forms] : []);
            this.allFormOptions.set(list.filter(f => f && f.name).map(f => ({ label: f.name, value: f.name })));
          },
          error: () => {}
        });
      }
    });
  }

  private buildFilterParams(page: number, limit: number) {
    const params: any = {
      page,
      limit
    };

    const q = this.filterSearch();
    if (q && q.trim()) params.search = q.trim();

    const forms = this.filterSelectedForms();
    if (forms && forms.length > 0) params.forms = forms;

    const status = this.filterStatus();
    if (status && status.length > 0) params.status = status;

    const requester = this.filterRequester();
    if (requester && requester.trim()) params.requester = requester.trim();

    const preset = this.filterDatePreset();
    if (preset === 'today') {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      params.dateFrom = today.toISOString();
    } else if (preset === 'week') {
      const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      params.dateFrom = weekAgo.toISOString();
    } else if (preset === 'month') {
      const startOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
      params.dateFrom = startOfMonth.toISOString();
    } else if (preset === 'custom') {
      if (this.filterDateFrom()) params.dateFrom = this.filterDateFrom()!.toISOString();
      if (this.filterDateTo()) params.dateTo = this.filterDateTo()!.toISOString();
    }

    if (this.filterAllUsers() && this.canAdminForms()) {
      params.allUsers = true;
    }

    return params;
  }

  toggleAllUsersFilter() {
    if (!this.canAdminForms()) return;
    this.filterAllUsers.update(v => !v);
    this.onFilterChange();
  }

  confirmDeleteSubmission(subOrTask: any) {
    if (!this.canAdminForms() || !subOrTask) return;
    this.subToDelete.set(subOrTask);
    this.deleteComment.set('');
    this.deleteError.set('');
    this.showDeleteDialog.set(true);
  }

  openReassignDialog(item: any, targetType: 'requester' | 'assignee', event?: Event) {
    event?.stopPropagation();
    if (!this.canAdminForms() || !item) return;
    this.reassignItem.set(item);
    this.reassignTargetType.set(targetType);
    this.showReassignDialog.set(true);
  }

  executeReassign(event: ReassignConfirmEvent) {
    if (!this.canAdminForms() || !event?.submissionId) return;
    this.isReassigning.set(true);

    this.productionService.reassignSubmissionUser(event.submissionId, {
      targetType: event.targetType,
      newUserId: event.newUserId,
      reason: event.reason,
      stateId: event.stateId
    }).subscribe({
      next: (res) => {
        this.isReassigning.set(false);
        this.showReassignDialog.set(false);
        const toName = res?.data?.toUser?.name || 'el nuevo usuario';
        this.messageService.add({
          severity: 'success',
          summary: event.targetType === 'requester' ? 'Solicitante Actualizado' : 'Etapa Reasignada',
          detail: event.targetType === 'requester'
            ? `El solicitante de la solicitud #${event.submissionId} cambió a ${toName}.`
            : `La etapa en curso de la solicitud #${event.submissionId} fue reasignada a ${toName}.`
        });

        if (this.showDetailsDialog() && this.selectedDetails()?.id === event.submissionId) {
          this.viewSubmissionDetails(event.submissionId);
        }

        this.loadRequests();
        this.loadPendingTasks();
      },
      error: (err) => {
        this.isReassigning.set(false);
        this.messageService.add({
          severity: 'error',
          summary: 'Error al reasignar',
          detail: err?.error?.message || 'No se pudo realizar la reasignación.'
        });
      }
    });
  }

  executeDeleteSubmission() {
    if (!this.canAdminForms()) return;
    const sub = this.subToDelete();
    const subId = sub?.submissionId || sub?.id;
    if (!subId) return;

    const comment = this.deleteComment().trim();
    if (!comment) {
      this.deleteError.set('Debes ingresar obligatoriamente un motivo para eliminar la solicitud.');
      return;
    }

    this.deleteError.set('');
    this.isDeletingSub.set(true);

    this.productionService.deleteSubmission(subId, comment).subscribe({
      next: () => {
        this.isDeletingSub.set(false);
        this.showDeleteDialog.set(false);
        this.messageService.add({
          severity: 'success',
          summary: 'Solicitud Eliminada',
          detail: `La solicitud #${subId} ha sido eliminada correctamente.`
        });

        if (this.showDetailsDialog() && this.selectedDetails()?.id === subId) {
          this.viewSubmissionDetails(subId);
        }

        this.loadRequests();
        this.loadPendingTasks();
      },
      error: (err) => {
        this.isDeletingSub.set(false);
        this.messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: err?.error?.message || 'Ocurrió un error al intentar eliminar la solicitud.'
        });
      }
    });
  }

  canCancelSubmission(subOrTask: any): boolean {
    if (!subOrTask) return false;
    const status = subOrTask.status || subOrTask.submissionStatus;
    if (['Completed', 'Approved', 'Deleted', 'Cancelled', 'Blocked'].includes(status)) return false;
    const currentUser = this.authService.currentUser();
    if (!currentUser) return false;
    return (
      (!!subOrTask.requesterUserId && Number(currentUser.id) === Number(subOrTask.requesterUserId)) ||
      (!!subOrTask.requesterEmail && !!currentUser.email && subOrTask.requesterEmail.toLowerCase().trim() === currentUser.email.toLowerCase().trim())
    );
  }

  confirmCancelSubmission(subOrTask: any) {
    if (!this.canCancelSubmission(subOrTask)) return;
    this.subToCancel.set(subOrTask);
    this.cancelComment.set('');
    this.cancelError.set('');
    this.showCancelDialog.set(true);
  }

  executeCancelSubmission() {
    const sub = this.subToCancel();
    const subId = sub?.submissionId || sub?.id;
    if (!subId || !this.canCancelSubmission(sub)) return;

    const comment = this.cancelComment().trim();
    if (!comment) {
      this.cancelError.set('Debes ingresar obligatoriamente un motivo para cancelar la solicitud.');
      return;
    }

    this.cancelError.set('');
    this.isCancellingSub.set(true);

    this.productionService.cancelSubmission(subId, comment).subscribe({
      next: () => {
        this.isCancellingSub.set(false);
        this.showCancelDialog.set(false);
        this.messageService.add({
          severity: 'success',
          summary: 'Solicitud Cancelada',
          detail: `La solicitud #${subId} ha sido cancelada correctamente.`
        });

        if (this.showDetailsDialog() && this.selectedDetails()?.id === subId) {
          this.viewSubmissionDetails(subId);
        }

        this.loadRequests();
        this.loadPendingTasks();
      },
      error: (err) => {
        this.isCancellingSub.set(false);
        this.messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: err?.error?.message || 'Ocurrió un error al intentar cancelar la solicitud.'
        });
      }
    });
  }

  canReturnToPreviousStage(subOrTask: any): boolean {
    if (!subOrTask) return false;
    const status = subOrTask.status || subOrTask.submissionStatus;
    if (status === 'Deleted' || status === 'Cancelled') return false;
    const currentUser = this.authService.currentUser();
    if (!currentUser) return false;
    const isCreator =
      (subOrTask.requesterUserId && Number(currentUser.id) === Number(subOrTask.requesterUserId)) ||
      (subOrTask.requesterEmail && currentUser.email && subOrTask.requesterEmail.toLowerCase().trim() === currentUser.email.toLowerCase().trim());
    if (!isCreator) return false;
    const stages = subOrTask.returnableStages;
    return Array.isArray(stages) && stages.length > 0;
  }

  canReturnToThisStage(req: any, hStage: any): boolean {
    if (!this.canReturnToPreviousStage(req)) return false;
    if (hStage.status !== 'Approved' || !hStage.stageId) return false;
    const stages = req.returnableStages || [];
    return stages.some((s: any) => Number(s.stageId) === Number(hStage.stageId) && (!hStage.submissionId || Number(s.submissionId) === Number(hStage.submissionId)));
  }

  openReturnToSpecificStageDialog(req: any, hStage: any) {
    if (!this.canReturnToPreviousStage(req)) return;
    this.subToReturn.set(req);
    const stages = req.returnableStages || [];
    const target = stages.find((s: any) => Number(s.stageId) === Number(hStage.stageId) && (!hStage.submissionId || Number(s.submissionId) === Number(hStage.submissionId)));
    this.selectedReturnStageOption = target || (stages.length > 0 ? stages[stages.length - 1] : null);
    this.returnStageComment.set('');
    this.returnStageError.set('');
    this.returnStageTempFiles.set([]);
    this.showReturnStageDialog.set(true);
  }

  openReturnStageDialog(subOrTask: any) {
    if (!this.canReturnToPreviousStage(subOrTask)) return;
    this.subToReturn.set(subOrTask);
    const stages = subOrTask.returnableStages || [];
    this.selectedReturnStageOption = stages.length > 0 ? stages[stages.length - 1] : null;
    this.returnStageComment.set('');
    this.returnStageError.set('');
    this.returnStageTempFiles.set([]);
    this.showReturnStageDialog.set(true);
  }

  onReturnStageFileSelected(event: any) {
    const files: FileList = event.target?.files;
    if (!files || files.length === 0) return;

    const maxMB = 20;
    const currentList = [...this.returnStageTempFiles()];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (file.size > maxMB * 1024 * 1024) {
        this.messageService.add({
          severity: 'error',
          summary: 'Archivo demasiado grande',
          detail: `El archivo "${file.name}" supera el tamaño máximo permitido (${maxMB}MB).`
        });
        continue;
      }
      currentList.push(file);
    }

    this.returnStageTempFiles.set(currentList);
    event.target.value = '';
  }

  removeReturnStageSelectedFile(index: number) {
    const current = [...this.returnStageTempFiles()];
    current.splice(index, 1);
    this.returnStageTempFiles.set(current);
  }

  async executeReturnToStage() {
    const sub = this.subToReturn();
    const subId = sub?.submissionId || sub?.id;
    if (!subId) return;

    if (!this.selectedReturnStageOption || !this.selectedReturnStageOption.stageId) {
      this.returnStageError.set('Debes seleccionar la etapa previa a la cual deseas regresar la solicitud.');
      return;
    }

    const comment = this.returnStageComment().trim();
    if (!comment) {
      this.returnStageError.set('Debes ingresar obligatoriamente el comentario indicando por qué se regresa a esa etapa y qué se debe corregir o ajustar.');
      return;
    }

    this.returnStageError.set('');
    this.isReturningStage.set(true);

    const uploadedAttachments: { name: string; url: string }[] = [];
    const filesToUpload = this.returnStageTempFiles();
    if (filesToUpload.length > 0) {
      const folderPath = `dynamic-submissions/sub_${subId}/returns`;
      for (const file of filesToUpload) {
        const res = await this.azureService.uploadFile(file, { containerName: 'private', folderPath });
        if (res.success && res.url) {
          uploadedAttachments.push({ name: file.name, url: res.url });
        } else {
          this.isReturningStage.set(false);
          this.returnStageError.set(`No se pudo subir el archivo adjunto: ${file.name}.`);
          this.messageService.add({
            severity: 'error',
            summary: 'Error de carga',
            detail: `No se pudo subir el archivo adjunto: ${file.name}. ${res.error || ''}`
          });
          return;
        }
      }
    }

    this.productionService.returnSubmissionToStage(
      subId,
      Number(this.selectedReturnStageOption.stageId),
      comment,
      this.selectedReturnStageOption.submissionId ? Number(this.selectedReturnStageOption.submissionId) : undefined,
      uploadedAttachments.length > 0 ? uploadedAttachments : undefined
    ).subscribe({
      next: () => {
        const targetName = this.selectedReturnStageOption?.stageName || 'la etapa seleccionada';
        this.isReturningStage.set(false);
        this.returnStageTempFiles.set([]);
        this.showReturnStageDialog.set(false);
        if (this.showActionDialog()) {
          this.showActionDialog.set(false);
        }
        this.messageService.add({
          severity: 'success',
          summary: 'Solicitud Regresada a Etapa Previa',
          detail: `La solicitud #${subId} fue regresada a "${targetName}". El responsable ha sido notificado con tus observaciones.`
        });

        if (this.showDetailsDialog() && (this.selectedDetails()?.id === subId || this.selectedDetails()?.submissionId === subId)) {
          this.viewSubmissionDetails(subId);
        }

        this.loadPendingTasks();
        this.loadRequests();
      },
      error: (err) => {
        this.isReturningStage.set(false);
        this.returnStageError.set(err?.error?.message || 'Ocurrió un error al intentar regresar la solicitud a la etapa seleccionada.');
        this.messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: err?.error?.message || 'Ocurrió un error al intentar regresar la solicitud a la etapa seleccionada.'
        });
      }
    });
  }

  pendingTasks = signal<any[]>([]);
  loadingTasks = signal<boolean>(false);
  showActionDialog = signal<boolean>(false);
  loadingAction = signal<boolean>(false);
  selectedTask = signal<any>(null);
  comments = signal<string>('');
  chosenNextAssignee: any = null;
  chosenMemberUserId: number | null = null;
  stageFormFields = signal<any[]>([]);
  stageFormValues: Record<string, string> = {};
  loadingStageFields = signal<boolean>(false);
  stageTempFiles: Record<string, File[]> = {};

  loading = signal<boolean>(true);
  loading$ = toObservable(this.loading);

  previewFile = signal<File | string | null>(null);
  previewVisible = signal<boolean>(false);
  isPreviewLoading = signal<boolean>(false);

  slaRulesVisible = signal<boolean>(false);

  showHistorical = signal<boolean>(false);
  showDetailsDialog = signal<boolean>(false);
  loadingDetails = signal<boolean>(false);
  selectedDetails = signal<any>(null);

  workflowStages: { id: string; label: string }[] = [];

  activeRequests = computed(() => this.requests().filter(r => r.stage !== 'completed'));
  historicalRequests = computed(() => this.requests().filter(r => r.stage === 'completed'));

  canViewHistory = computed(() => {
    const user = this.authService.currentUser();

    return user?.permissions?.some(p =>
      ['production_management', 'admin_panel'].includes(p.toLowerCase())
    ) ?? false;
  });

  canCreateRequest = computed(() => {
    return !!this.authService.currentUser();
  });

  getUserTeamId(): number | null {
    const user = this.authService.currentUser();
    if (!user) return null;
    if (user.teamId != null && !isNaN(Number(user.teamId)) && Number(user.teamId) > 0) {
      return Number(user.teamId);
    }
    const allTeams = this.teams() || [];
    if (user.teams && user.teams.length > 0) {
      const firstTeamName = (user.teams[0] || '').trim().toLowerCase();
      const matched = allTeams.find((t: any) => (t.name || '').trim().toLowerCase() === firstTeamName);
      if (matched) return Number(matched.id);
    }
    const matchedByMember = allTeams.find((t: any) =>
      Number(t.leaderId) === Number(user.id) ||
      (Array.isArray(t.users) && t.users.some((u: any) => Number(u.id) === Number(user.id)))
    );
    return matchedByMember ? Number(matchedByMember.id) : null;
  }

  getUserTeamName(): string {
    const user = this.authService.currentUser();
    if (!user) return 'Sin equipo';
    const teamId = this.getUserTeamId();
    const allTeams = this.teams() || [];
    if (teamId) {
      const found = allTeams.find((t: any) => Number(t.id) === Number(teamId));
      if (found && found.name) return found.name;
    }
    if (user.teams && user.teams.length > 0 && user.teams[0]) {
      return user.teams[0];
    }
    return 'Sin equipo asignado';
  }

  ref: DynamicDialogRef | undefined | null;

  now = signal<Date>(new Date());
  private intervalId: any;
  private alertedRequests = new Set<number>();

  campaignTypeSelectionVisible = signal<boolean>(false);

  showTypeSelectionDialog = signal<boolean>(false);
  loadingRequestTypes = signal<boolean>(false);
  requestTypes = signal<any[]>([]);
  selectedRequestTypes = signal<any[]>([]);
  parentFormGroups = signal<any[]>([]);
  detailsParentFormGroups = signal<any[]>([]);
  showFormDialog = signal<boolean>(false);
  currentFormIndex = signal<number>(0);
  currentFormFields = signal<any[]>([]);
  initialForms = signal<any[]>([]);
  selectedInitialFormId = signal<number | null>(null);
  selectedInitialForm = computed(() => this.initialForms().find(f => f.id === this.selectedInitialFormId()) || null);
  teams = signal<any[]>([]);
  initialFormFields = signal<any[]>([]);
  initialFormValues = signal<Record<string, string>>({});
  formValues: Record<string, string> = {};
  isProcessingMove = signal<boolean>(false);
  currentRequestProcessing: ProductionRequest | null = null;

  requireClosingStep = signal<boolean>(false);
  selectedClosingType = signal<'form' | 'workflow'>('form');
  selectedClosingFormId = signal<number | null>(null);
  selectedClosingWorkflowId = signal<number | null>(null);
  availableClosingForms = signal<any[]>([]);
  availableClosingWorkflows = signal<any[]>([]);
  closingTypeOptions = [
    { label: 'Formulario Específico (Decisión / Reporte)', value: 'form' },
    { label: 'Flujo de Trabajo Adicional (Secuencia de Etapas)', value: 'workflow' }
  ];

  getInitialFormClosingInfo(): { requireClosingStep: boolean; closingType: 'form' | 'workflow'; targetName: string } {
    const formId = this.selectedInitialFormId();
    if (!formId) {
      return { requireClosingStep: false, closingType: 'form', targetName: '' };
    }
    const form = this.initialForms().find(f => f.id === formId);
    if (!form || !form.metadata) {
      return { requireClosingStep: false, closingType: 'form', targetName: '' };
    }
    try {
      const meta = typeof form.metadata === 'object' ? form.metadata : JSON.parse(form.metadata);
      const cfg = meta.closingConfig;
      if (!cfg || !cfg.requireClosingStep) {
        return { requireClosingStep: false, closingType: 'form', targetName: '' };
      }
      const type = cfg.closingType || 'form';
      let name = '';
      if (type === 'form') {
        const targetFormId = cfg.closingFormId || cfg.formId;
        const f = this.availableClosingForms().find(x => x.id === targetFormId);
        name = f ? f.name : (targetFormId ? `Formulario #${targetFormId}` : 'Formulario no especificado');
      } else {
        const targetWfId = cfg.closingWorkflowId || cfg.workflowId;
        const wf = this.availableClosingWorkflows().find(x => x.id === targetWfId);
        name = wf ? wf.name : (targetWfId ? `Flujo #${targetWfId}` : 'Flujo no especificado');
      }
      return {
        requireClosingStep: true,
        closingType: type,
        targetName: name
      };
    } catch(e) {
      return { requireClosingStep: false, closingType: 'form', targetName: '' };
    }
  }

  ngOnInit() {
    this.searchSub = this.searchSubject.pipe(
      debounceTime(300)
    ).subscribe(() => {
      this.onFilterChange();
    });

    this.requesterSub = this.requesterSubject.pipe(
      debounceTime(300)
    ).subscribe(() => {
      this.onFilterChange();
    });

    this.loadAllForms();
    this.loadRequests();
    this.loadWorkflowStages();
    this.loadPendingTasks();

    this.queryParamsSub = this.route.queryParams.subscribe(params => {
      if (params['action'] === 'open' && params['requestName']) {
        this.handleDeepLink(params['requestName']);
      }
      if (params['openSubmissionId']) {
        const subId = Number(params['openSubmissionId']);
        if (!isNaN(subId) && subId > 0) {
          this.router.navigate([], {
            queryParams: { openSubmissionId: null, _t: null },
            queryParamsHandling: 'merge',
            replaceUrl: true
          });
          this.openSubmissionFromNotification(subId);
        }
      }
    });

    this.intervalId = setInterval(() => {
      this.now.set(new Date());
      this.checkSLAAlerts();
    }, 60000);
  }

  openSubmissionFromNotification(submissionId: number) {
    const existingTask = (this.pendingTasks() || []).find(
      (t: any) => Number(t?.submissionId) === submissionId
    );
    if (existingTask) {
      this.openActionDialog(existingTask);
      return;
    }

    this.productionService.getPendingApprovals({ search: `#${submissionId}`, page: 1, limit: 20 }).subscribe({
      next: (res) => {
        const list = res && Array.isArray(res.data) ? res.data : (Array.isArray(res) ? res : []);
        const matchedTask = list.find((t: any) => Number(t?.submissionId) === submissionId);
        if (matchedTask) {
          this.openActionDialog(matchedTask);
        } else {
          this.viewSubmissionDetails(submissionId);
        }
      },
      error: () => {
        this.viewSubmissionDetails(submissionId);
      }
    });
  }

  handleDeepLink(requestName: string) {
    if (this.loading()) {
      this.loading$.pipe(
        filter(loading => !loading),
        take(1)
      ).subscribe(() => {
        this.findAndOpenRequest(requestName);
      });
    } else {
      this.findAndOpenRequest(requestName);
    }
  }

  findAndOpenRequest(name: string) {
    const request = this.requests().find(r => r.name === name);
    if (request) {
      this.openDialog(request);

      this.router.navigate([], {
        queryParams: { action: null, requestName: null },
        queryParamsHandling: 'merge'
      });
    } else {
      this.messageService.add({
        severity: 'warn',
        summary: 'Solicitud no encontrada',
        detail: `No se encontró la solicitud "${name}".`
      });
    }
  }

  ngOnDestroy() {
    this.searchSub?.unsubscribe();
    this.requesterSub?.unsubscribe();
    this.queryParamsSub?.unsubscribe();
    this.requestsLoadSub?.unsubscribe();
    this.tasksLoadSub?.unsubscribe();
    if (this.intervalId) {
      clearInterval(this.intervalId);
    }
  }

  loadRequests() {
    this.requestsLoadSub?.unsubscribe();
    const seq = ++this.requestsSeq;
    this.loading.set(true);
    const params = this.buildFilterParams(this.historyPage(), this.historyLimit());
    this.requestsLoadSub = this.productionService.getDynamicSubmissions(params).subscribe({
      next: (res) => {
        if (seq !== this.requestsSeq) return;
        if (res && res.data) {
          this.dynamicSubmissions.set(res.data);
          this.historyTotal.set(res.total || 0);
          this.recordKnownForms(res.data);
        } else if (Array.isArray(res)) {
          this.dynamicSubmissions.set(res);
          this.historyTotal.set(res.length);
          this.recordKnownForms(res);
        }
        this.loading.set(false);
      },
      error: () => {
        if (seq !== this.requestsSeq) return;
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'No se pudieron cargar las solicitudes.' });
        this.loading.set(false);
      }
    });
  }

  loadWorkflowStages() {
    this.productionService.getWorkflowStages().subscribe({
      next: (stages) => {
        this.workflowStages = stages;
      },
      error: (error) => {
        console.error('Error loading workflow stages', error);
      }
    });
  }

  getSLAStatus(deliveryDate?: string): 'success' | 'warn' | 'danger' {
    if (!deliveryDate) return 'success';

    const deadline = new Date(deliveryDate).getTime();
    const now = this.now().getTime();
    const diff = deadline - now;

    if (diff < 0) {
      return 'danger';
    } else if (diff < 24 * 60 * 60 * 1000) {
      return 'warn';
    } else {
      return 'success';
    }
  }

  getRemainingTime(deliveryDate?: string): string {
    if (!deliveryDate) return '';

    const deadline = new Date(deliveryDate).getTime();
    const now = this.now().getTime();
    let diff = deadline - now;
    const isOverdue = diff < 0;

    diff = Math.abs(diff);

    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));

    let timeString = '';
    if (days > 0) timeString += `${days}d `;
    if (hours > 0) timeString += `${hours}h `;
    timeString += `${minutes}m`;

    return isOverdue ? `Vencido hace ${timeString}` : `${timeString} restantes`;
  }

  getTotalTime(request: ProductionRequest): string {
    if (!request.requestDate || !request.deliveryDate) return 'N/A';

    const start = new Date(request.requestDate).getTime();
    const end = new Date(request.deliveryDate).getTime();
    const diff = Math.abs(end - start);

    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));

    let result = '';
    if (days > 0) result += `${days}d `;
    result += `${hours}h`;

    return result;
  }

  checkSLAAlerts() {
    const now = this.now().getTime();
    const twoHours = 2 * 60 * 60 * 1000;

    this.requests().forEach(request => {
      if (!request.deliveryDate || request.stage === 'completed' || this.alertedRequests.has(request.id)) return;

      const deadline = new Date(request.deliveryDate).getTime();
      const diff = deadline - now;

      if (diff > 0 && diff <= twoHours) {
        this.messageService.add({
          severity: 'warn',
          summary: 'Atención: SLA Próximo',
          detail: `La solicitud "${request.name}" vence en menos de 2 horas.`,
          life: 5000
        });
        this.alertedRequests.add(request.id);
      }
    });
  }

  openDialog(request?: ProductionRequest, readonly: boolean = false) {
    if (!request) {
      this.openBetaRequestWizard();
    } else {
      this.ref = this.dialogService.open(ProductionDetailDialogComponent, {
        header: readonly ? 'Detalles de Solicitud' : 'Editar Solicitud',
        width: '70%',
        contentStyle: { overflow: 'auto' },
        baseZIndex: 10000,
        maximizable: true,
        breakpoints: {
          '960px': '75vw',
          '640px': '90vw'
        },
        data: { id: request.id, readonly }
      });

      if (this.ref) {
        this.ref.onClose.subscribe((result: Partial<ProductionRequest>) => {
          if (result) {

            this.loadRequests();
          }
        });
      }
    }
  }

  evaluateDefaultValueExpression(f: any): string {
    if (!f.defaultValueExpression) return '';

    const now = new Date();
    const pad = (n: number) => n.toString().padStart(2, '0');
    const formattedDateTimeLocal = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
    const formattedDate = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}`;
    const userName = this.authService.currentUser()?.name || '';
    const userEmail = this.authService.currentUser()?.email || '';

    let evaluated = f.defaultValueExpression;
    if (evaluated.includes('{{CURRENT_DATE_TIME}}')) {
      if (f.type === 'datetime') {
        evaluated = evaluated.replace(/\{\{CURRENT_DATE_TIME\}\}/g, formattedDateTimeLocal);
      } else if (f.type === 'date') {
        evaluated = evaluated.replace(/\{\{CURRENT_DATE_TIME\}\}/g, formattedDate);
      } else if (f.type === 'date_range') {
        return JSON.stringify({ start: formattedDate, end: formattedDate });
      } else if (f.type === 'datetime_range') {
        return JSON.stringify({ start: formattedDateTimeLocal, end: formattedDateTimeLocal });
      } else {
        const formattedDateTimeSpace = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
        evaluated = evaluated.replace(/\{\{CURRENT_DATE_TIME\}\}/g, formattedDateTimeSpace);
      }
    }
    if (evaluated.includes('{{LOGGED_USER_NAME}}')) {
      evaluated = evaluated.replace(/\{\{LOGGED_USER_NAME\}\}/g, userName);
    }
    if (evaluated.includes('{{LOGGED_USER_EMAIL}}')) {
      evaluated = evaluated.replace(/\{\{LOGGED_USER_EMAIL\}\}/g, userEmail);
    }
    if (evaluated.includes('{{LOGGED_USER_AREA}}')) {
      const userArea = this.authService.currentUser()?.teams?.[0] || '';
      evaluated = evaluated.replace(/\{\{LOGGED_USER_AREA\}\}/g, userArea);
    }
    return evaluated;
  }

  openBetaRequestWizard() {
    this.loadingRequestTypes.set(true);
    this.initialForms.set([]);
    this.initialFormValues.set({});
    this.dynamicListRows = {};
    this.selectedInitialFormId.set(null);

    this.requireClosingStep.set(false);
    this.selectedClosingType.set('form');
    this.selectedClosingFormId.set(null);
    this.selectedClosingWorkflowId.set(null);

    if (this.canAdminForms()) {
      this.productionService.adminGetForms().subscribe({
        next: (forms) => {
          this.availableClosingForms.set((forms || []).filter(f => f.isActive !== false));
        },
        error: () => {}
      });

      this.productionService.adminGetWorkflows().subscribe({
        next: (wfs) => {
          this.availableClosingWorkflows.set((wfs || []).filter(w => w.isActive !== false));
        },
        error: () => {}
      });
    }

    forkJoin({
      forms: this.productionService.getInitialForm().pipe(catchError((err) => {
        console.error('Error loading initial forms:', err);
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'No se pudo cargar la lista de formularios iniciales.' });
        return of([]);
      })),
      teamsRes: this.teamService.getTeams().pipe(catchError((err) => {
        console.error('Error loading teams:', err);
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'No se pudieron cargar los equipos.' });
        return of({ success: false, data: [] });
      }))
    }).subscribe({
      next: ({ forms, teamsRes }) => {
        if (teamsRes && teamsRes.success) {
          this.teams.set((teamsRes.data || []).map((t: any) => {
            let defaultMode: 'leader' | 'random' | 'workflow' = 'leader';
            if (!t.leaderId && (!t.users || t.users.length === 0)) {
              defaultMode = 'workflow';
            } else if (!t.leaderId && t.users && t.users.length > 0) {
              defaultMode = 'random';
            }
            return {
              ...t,
              selected: false,
              assignmentMode: defaultMode,
              selectedSubteamId: 0
            };
          }));
        }

        const userTeamId = this.getUserTeamId();
        const rawForms = Array.isArray(forms) ? forms : (forms ? [forms] : []);

        const allowedForms = rawForms.filter(f => {
          if (!userTeamId) return false;
          let meta: any = {};
          if (f.metadata) {
            try {
              meta = typeof f.metadata === 'object' ? f.metadata : JSON.parse(f.metadata);
            } catch (e) {
              meta = {};
            }
          }
          const allowedCreatorTeamIds: number[] = Array.isArray(meta?.allowedCreatorTeamIds)
            ? meta.allowedCreatorTeamIds.map((id: any) => Number(id)).filter((id: number) => !isNaN(id) && id > 0)
            : [];
          return allowedCreatorTeamIds.length > 0 && allowedCreatorTeamIds.includes(Number(userTeamId));
        });

        const formsList = allowedForms.map(f => ({
          ...f,
          disabled: !f.workflowId
        }));

        this.initialForms.set(formsList);
        const usableForms = formsList.filter(f => f.workflowId);
        if (usableForms.length === 1) {
          this.selectedInitialFormId.set(usableForms[0].id);
        }

        this.showTypeSelectionDialog.set(true);

        if (formsList.length > 0) {
          const fieldsObservables = formsList.map(form =>
            this.productionService.getDynamicFormFields(form.id)
          );

          forkJoin(fieldsObservables).subscribe({
            next: (allFieldsArray: any[][]) => {
              const vals: Record<string, string> = {};
              formsList.forEach((form, idx) => {
                const fields = (allFieldsArray[idx] || []).filter(f => f.isActive !== false);
                form.fields = fields;
                fields.forEach((f: any) => {
                  if (f.metadata) {
                    if (typeof f.metadata === 'string') {
                      try { f.metadata = JSON.parse(f.metadata); } catch(e){}
                    }
                  } else {
                    f.metadata = {};
                  }
                  if (f.defaultValueExpression) {
                    vals[form.id + '_' + f.name] = this.evaluateDefaultValueExpression(f);
                  } else {
                    vals[form.id + '_' + f.name] = '';
                  }

                  if (f.type === 'dynamic_list') {
                    this.initDynamicListField(form.id + '_' + f.name, vals[form.id + '_' + f.name]);
                  }
                  if (f.type === 'multiselect') {
                    this.initMultiselectField(form.id + '_' + f.name, vals[form.id + '_' + f.name]);
                  }
                });
                form.fields = fields;
              });
              this.initialFormValues.set(vals);
              this.loadingRequestTypes.set(false);
            },
            error: (err) => {
              console.error('Error loading fields:', err);
              this.messageService.add({ severity: 'error', summary: 'Error', detail: 'No se pudieron cargar los campos de los formularios.' });
              this.loadingRequestTypes.set(false);
            }
          });
        } else {
          this.loadingRequestTypes.set(false);
        }
      }
    });
  }

  shouldHideTargetTeamsSection(form?: any): boolean {
    const target = form ?? this.initialForms().find(f => f.id === this.selectedInitialFormId());
    if (!target || !target.workflowId || !target.metadata) return false;
    try {
      const meta = typeof target.metadata === 'object' ? target.metadata : JSON.parse(target.metadata);
      return meta?.hideTargetTeamsSection === true;
    } catch {
      return false;
    }
  }

  async submitInitialRequest() {
    const formId = this.selectedInitialFormId();
    if (!formId) {
      this.messageService.add({ severity: 'warn', summary: 'Atención', detail: 'Debe seleccionar un Formulario de Solicitud Inicial.' });
      return;
    }
    const form = this.initialForms().find(f => f.id === formId);
    if (!form) return;

    if (!form.workflowId) {
      this.messageService.add({
        severity: 'error',
        summary: 'Formulario Sin Flujo',
        detail: 'Este formulario no tiene un flujo de trabajo asociado y no puede ser enviado.'
      });
      return;
    }

    const values = this.initialFormValues();
    for (const field of (form.fields || [])) {
      if (field.isRequired && field.type !== 'section_header' && this.isFieldVisible(field, form.fields, values, form.id)) {
        if (field.type === 'file') {
          const files = this.getInitialSelectedFiles(form.id, field.name);
          if (files.length === 0) {
            this.messageService.add({
              severity: 'error',
              summary: 'Error de Validación',
              detail: `El campo "${field.label}" requiere cargar al menos un archivo.`
            });
            return;
          }
        } else if (field.type === 'date_range' || field.type === 'datetime_range') {
          const val = values[form.id + '_' + field.name];
          if (this.isDateRangeIncomplete(val)) {
            this.messageService.add({
              severity: 'error',
              summary: 'Error de Validación',
              detail: `El campo "${field.label}" requiere seleccionar tanto la fecha de inicio como la fecha de fin.`
            });
            return;
          }
        } else {
          const val = values[form.id + '_' + field.name];
          if (val === undefined || val === null || String(val).trim() === '') {
            this.messageService.add({
              severity: 'error',
              summary: 'Error de Validación',
              detail: `El campo "${field.label}" es obligatorio.`
            });
            return;
          }
        }
      }
    }

    const hideTargetTeams = this.shouldHideTargetTeamsSection(form);
    const selectedTeams = hideTargetTeams ? [] : this.teams().filter(t => t.selected);
    if (!hideTargetTeams && selectedTeams.length === 0) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Atención',
        detail: 'Debe seleccionar al menos un Equipo / Área destinataria para procesar la solicitud.'
      });
      return;
    }

    this.loadingRequestTypes.set(true);

    for (const field of (form.fields || [])) {
      if (field.type === 'file') {
        const fileKey = form.id + '_' + field.name;
        const filesToUpload = this.tempFiles[fileKey] || [];
        if (filesToUpload.length > 0) {
          const uploadResults = [];
          for (const file of filesToUpload) {
            const folderPath = `initial-submissions/form_${form.id}/${field.name}`;
            const res = await this.azureService.uploadFile(file, { containerName: 'private', folderPath });
            if (res.success) {
              uploadResults.push({ name: file.name, url: res.url });
            } else {
              this.messageService.add({ severity: 'error', summary: 'Error de carga', detail: `No se pudo subir el archivo: ${file.name}. ${res.error}` });
              this.loadingRequestTypes.set(false);
              return;
            }
          }
          values[fileKey] = JSON.stringify(uploadResults);
        }
      }
    }

    const targetTeams = selectedTeams.map(t => {
      const isRandom = t.assignmentMode === 'random';
      const hasSubteam = isRandom && t.selectedSubteamId && t.selectedSubteamId > 0;
      return {
        teamId: t.id,
        subteamId: hasSubteam ? t.selectedSubteamId : null,
        assignmentMode: hasSubteam ? 'subteam_random' : (t.assignmentMode || 'leader')
      };
    });
    const targetTeamIds = selectedTeams.map(t => t.id);

    let closingConfig: any = {
      requireClosingStep: false,
      formId: null,
      workflowId: null
    };
    if (form.metadata) {
      try {
        const meta = typeof form.metadata === 'object' ? form.metadata : JSON.parse(form.metadata);
        if (meta && meta.closingConfig && meta.closingConfig.requireClosingStep) {
          closingConfig = {
            requireClosingStep: true,
            formId: meta.closingConfig.closingType === 'form' ? (meta.closingConfig.closingFormId || meta.closingConfig.formId) : null,
            workflowId: meta.closingConfig.closingType === 'workflow' ? (meta.closingConfig.closingWorkflowId || meta.closingConfig.workflowId) : null
          };
        }
      } catch(e) {}
    }

    const formValues: Record<string, string> = {};
    (form.fields || []).forEach((f: any) => {
      formValues[f.name] = values[form.id + '_' + f.name];
    });
    const submissions = [{ formId: form.id, values: formValues }];

    this.productionService.submitDynamicForm(form.id, formValues, undefined, submissions, targetTeamIds, targetTeams, closingConfig).subscribe({
      next: () => {
        this.showTypeSelectionDialog.set(false);
        this.messageService.add({
          severity: 'success',
          summary: 'Éxito',
          detail: hideTargetTeams
            ? 'Solicitud enviada exitosamente e iniciada en el flujo por defecto.'
            : 'Solicitud enviada exitosamente a los equipos seleccionados.'
        });
        this.tempFiles = {};
        this.loadRequests();
        this.loadingRequestTypes.set(false);
      },
      error: (err) => {
        this.messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: err?.error?.message || 'No se pudo registrar la solicitud.'
        });
        this.loadingRequestTypes.set(false);
      }
    });
  }

  loadFormFieldsForIndex(index: number) {
    const currentForm = this.selectedRequestTypes()[index];
    if (!currentForm) return;

    this.loadingRequestTypes.set(true);
    this.productionService.getDynamicFormFields(currentForm.id).subscribe({
      next: (fields) => {
        const initialValues: Record<string, string> = {};
        const now = new Date();
        const pad = (n: number) => n.toString().padStart(2, '0');
        const formattedDate = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
        const userName = this.authService.currentUser()?.name || '';
        const userEmail = this.authService.currentUser()?.email || '';

        fields.forEach(f => {
          if (f.metadata && typeof f.metadata === 'string') {
            try { f.metadata = JSON.parse(f.metadata); } catch(e){}
          }
          if (f.defaultValueExpression) {
            initialValues[f.name] = this.evaluateDefaultValueExpression(f);
          } else {
            initialValues[f.name] = '';
          }

          if (f.type === 'dynamic_list') {
            this.initDynamicListField(f.name, initialValues[f.name]);
          }
          if (f.type === 'multiselect') {
            this.initMultiselectField(f.name, initialValues[f.name]);
          }
        });

        this.formValues = initialValues;
        this.currentFormFields.set(fields);
        this.loadingRequestTypes.set(false);
      },
      error: (err) => {
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'No se pudieron cargar los campos del formulario.' });
        this.loadingRequestTypes.set(false);
      }
    });
  }

  cancelTypeSelection() {
    this.showTypeSelectionDialog.set(false);
  }

  continueTypeSelection() {
    const selected = this.requestTypes().filter(t => t.selected);
    if (selected.length === 0) {
      this.messageService.add({ severity: 'warn', summary: 'Atención', detail: 'Debe seleccionar al menos un tipo de solicitud.' });
      return;
    }
    this.selectedRequestTypes.set(selected);
    this.showTypeSelectionDialog.set(false);

    this.currentFormIndex.set(0);
    this.loadFormFieldsForIndex(0);
    this.showFormDialog.set(true);
  }

  cancelFormFlow() {
    this.showFormDialog.set(false);
  }

  continueFormFlow() {
    const fields = this.currentFormFields();
    for (const field of fields) {
      if (field.isRequired && field.type !== 'section_header' && this.isFieldVisible(field, fields, this.formValues)) {
        if (field.type === 'file') {
          const files = this.getSelectedFiles(field.name);
          const val = this.formValues[field.name];
          const hasUploaded = this.getUploadedFiles(val).length > 0;
          if (files.length === 0 && !hasUploaded) {
            this.messageService.add({
              severity: 'error',
              summary: 'Error de Validación',
              detail: `El campo "${field.label}" requiere cargar al menos un archivo.`
            });
            return;
          }
        } else if (field.type === 'date_range' || field.type === 'datetime_range') {
          const val = this.formValues[field.name];
          if (this.isDateRangeIncomplete(val)) {
            this.messageService.add({
              severity: 'error',
              summary: 'Error de Validación',
              detail: `El campo "${field.label}" requiere seleccionar tanto la fecha de inicio como la fecha de fin.`
            });
            return;
          }
        } else {
          const val = this.formValues[field.name];
          if (val === undefined || val === null || String(val).trim() === '') {
            this.messageService.add({
              severity: 'error',
              summary: 'Error de Validación',
              detail: `El campo "${field.label}" es obligatorio.`
            });
            return;
          }
        }
      }
    }

    const currentForm = this.selectedRequestTypes()[this.currentFormIndex()];
    this.uploadFilesAndSubmit(currentForm);
  }

  tempFiles: Record<string, File[]> = {};

  onFileSelected(event: any, field: any) {
    const files: FileList = event.target.files;
    if (!files || files.length === 0) return;

    const maxCount = field.metadata?.maxFileCount || 1;
    const maxMB = field.metadata?.maxFileSize || 10;
    const allowed = field.metadata?.allowedFormats ? field.metadata.allowedFormats.toLowerCase().split(',') : [];

    const currentList = this.tempFiles[field.name] || [];
    const newList = [...currentList];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];

      if (newList.length >= maxCount) {
        this.messageService.add({ severity: 'warn', summary: 'Límite excedido', detail: `Solo se permiten máximo ${maxCount} archivos en el campo "${field.label}".` });
        break;
      }

      if (file.size > maxMB * 1024 * 1024) {
        this.messageService.add({ severity: 'error', summary: 'Archivo muy grande', detail: `El archivo "${file.name}" supera el peso máximo permitido de ${maxMB}MB.` });
        continue;
      }

      const ext = file.name.substring(file.name.lastIndexOf('.')).toLowerCase();
      if (allowed.length > 0 && !allowed.includes(ext)) {
        this.messageService.add({ severity: 'error', summary: 'Formato no permitido', detail: `El formato de "${file.name}" no está permitido. Formatos aceptados: ${field.metadata.allowedFormats}.` });
        continue;
      }

      newList.push(file);
    }

    this.tempFiles[field.name] = newList;
    event.target.value = '';
  }

  getSelectedFiles(fieldName: string): File[] {
    return this.tempFiles[fieldName] || [];
  }

  removeSelectedFile(fieldName: string, index: number) {
    const current = this.tempFiles[fieldName] || [];
    current.splice(index, 1);
    this.tempFiles[fieldName] = current;
  }

  onInitialFileSelected(event: any, formId: number, field: any) {
    const files: FileList = event.target.files;
    if (!files || files.length === 0) return;

    const maxCount = field.metadata?.maxFileCount || 1;
    const maxMB = field.metadata?.maxFileSize || 10;
    const allowed = field.metadata?.allowedFormats ? field.metadata.allowedFormats.toLowerCase().split(',') : [];

    const fileKey = formId + '_' + field.name;
    const currentList = this.tempFiles[fileKey] || [];
    const newList = [...currentList];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];

      if (newList.length >= maxCount) {
        this.messageService.add({ severity: 'warn', summary: 'Límite excedido', detail: `Solo se permiten máximo ${maxCount} archivos en el campo "${field.label}".` });
        break;
      }

      if (file.size > maxMB * 1024 * 1024) {
        this.messageService.add({ severity: 'error', summary: 'Archivo muy grande', detail: `El archivo "${file.name}" supera el peso máximo permitido de ${maxMB}MB.` });
        continue;
      }

      const ext = file.name.substring(file.name.lastIndexOf('.')).toLowerCase();
      if (allowed.length > 0 && !allowed.includes(ext)) {
        this.messageService.add({ severity: 'error', summary: 'Formato no permitido', detail: `El formato de "${file.name}" no está permitido. Formatos aceptados: ${field.metadata.allowedFormats}.` });
        continue;
      }

      newList.push(file);
    }

    this.tempFiles[fileKey] = newList;
    event.target.value = '';
  }

  getInitialSelectedFiles(formId: number, fieldName: string): File[] {
    return this.tempFiles[formId + '_' + fieldName] || [];
  }

  removeInitialSelectedFile(formId: number, fieldName: string, index: number) {
    const fileKey = formId + '_' + fieldName;
    const current = this.tempFiles[fileKey] || [];
    current.splice(index, 1);
    this.tempFiles[fileKey] = current;
  }

  getUploadedFiles(valueStr: string): any[] {
    if (!valueStr) return [];
    try {
      const parsed = JSON.parse(valueStr);
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  downloadFormFile(file: any, event?: Event) {
    return this.downloadStageFormFile(file, event);
  }

  async uploadFilesAndSubmit(currentForm: any) {
    this.loadingRequestTypes.set(true);

    const fields = this.currentFormFields();

    for (const field of fields) {
      if (field.type === 'file') {
        const filesToUpload = this.tempFiles[field.name] || [];
        if (filesToUpload.length > 0) {
          const uploadResults = [];
          for (const file of filesToUpload) {
            const folderPath = `dynamic-submissions/temp_${Date.now()}/${field.name}`;
            const res = await this.azureService.uploadFile(file, { containerName: 'private', folderPath });
            if (res.success) {
              uploadResults.push({ name: file.name, url: res.url });
            } else {
              this.messageService.add({ severity: 'error', summary: 'Error de carga', detail: `No se pudo subir el archivo: ${file.name}. ${res.error}` });
              this.loadingRequestTypes.set(false);
              return;
            }
          }
          this.formValues[field.name] = JSON.stringify(uploadResults);
        }
      }
    }

    this.productionService.submitDynamicForm(currentForm.id, this.formValues).subscribe({
      next: (res) => {
        this.tempFiles = {};
        this.loadingRequestTypes.set(false);
        const nextIndex = this.currentFormIndex() + 1;
        if (nextIndex < this.selectedRequestTypes().length) {
          this.currentFormIndex.set(nextIndex);
          this.loadFormFieldsForIndex(nextIndex);
        } else {
          this.showFormDialog.set(false);
          this.messageService.add({
            severity: 'success',
            summary: 'Éxito',
            detail: 'Formularios enviados y registrados en base de datos exitosamente.'
          });
          this.loadRequests();
        }
      },
      error: (err) => {
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'No se pudo guardar la solicitud.' });
        this.loadingRequestTypes.set(false);
      }
    });
  }

  getTypeIcon(name: string | undefined | null): string {
    if (!name) return 'tag';
    const n = name.toUpperCase();
    if (n.includes('CONTENT')) return 'edit';
    if (n.includes('DATA')) return 'database';
    if (n.includes('ESTRATEGIA')) return 'lightbulb';
    if (n.includes('IMPLEMENTACIÓN')) return 'rocket';
    if (n.includes('TRÁFICO')) return 'trending-up';
    return 'tag';
  }

  getFormIcon(item: any): string {
    if (item && item.icon) {
      return item.icon;
    }
    const name = item ? (item.name || item.formName) : '';
    return this.getTypeIcon(name);
  }

  getFormIconColor(item: any): string {
    const name = item ? (item.name || item.formName || '') : '';
    const n = name.toUpperCase();
    if (n.includes('CONTENT')) return 'text-orange-500';
    if (n.includes('DATA')) return 'text-blue-500';
    if (n.includes('ESTRATEGIA')) return 'text-yellow-500';
    if (n.includes('IMPLEMENTACIÓN')) return 'text-red-500';
    if (n.includes('TRÁFICO')) return 'text-green-500';
    if (n.includes('PRUEBA')) return 'text-cyan-500';
    return 'text-secondary';
  }

  openPriorityPopover(event: Event, task: any, popover: Popover) {
    event.stopPropagation();
    if (!task?.canEditPriority || !task?.stateId) return;
    this.priorityPopoverTask.set(task);
    popover.toggle(event);
  }

  private getPrioritySortWeight(priority: string | null | undefined): number {
    const p = (priority || '').toLowerCase();
    if (p === 'alta') return 1;
    if (p === 'media') return 2;
    if (p === 'baja') return 3;
    return 4;
  }

  private sortPendingTasksByPriority(tasks: any[]): any[] {
    return [...tasks].sort((a, b) => {
      const diff = this.getPrioritySortWeight(a?.priority) - this.getPrioritySortWeight(b?.priority);
      if (diff !== 0) return diff;
      const timeA = a?.assignedAt ? new Date(a.assignedAt).getTime() : 0;
      const timeB = b?.assignedAt ? new Date(b.assignedAt).getTime() : 0;
      return timeB - timeA;
    });
  }

  selectTaskPriority(priority: 'Alta' | 'Media' | 'Baja' | null, popover: Popover) {
    const task = this.priorityPopoverTask();
    if (!task?.stateId || !task?.canEditPriority) {
      popover.hide();
      return;
    }

    const previousPriority = task.priority || null;
    if (previousPriority === priority) {
      popover.hide();
      return;
    }

    popover.hide();

    // Actualización optimista inmediata (sin recargar todo el listado)
    this.pendingTasks.update(tasks =>
      this.sortPendingTasksByPriority(
        tasks.map(t => t.stateId === task.stateId ? { ...t, priority } : t)
      )
    );
    this.priorityPopoverTask.set({ ...task, priority });

    this.productionService.setStagePriority(task.stateId, priority).subscribe({
      next: () => {
        this.messageService.add({
          severity: 'success',
          summary: priority ? `Prioridad ${priority}` : 'Prioridad removida',
          detail: priority
            ? `Se asignó prioridad ${priority.toLowerCase()} a tu etapa en la solicitud #${task.submissionId || task.id}.`
            : `Se quitó la prioridad de tu etapa en la solicitud #${task.submissionId || task.id}.`
        });
      },
      error: (err) => {
        // Revertir al color/prioridad anterior si falla en BD
        this.pendingTasks.update(tasks =>
          this.sortPendingTasksByPriority(
            tasks.map(t => t.stateId === task.stateId ? { ...t, priority: previousPriority } : t)
          )
        );
        this.messageService.add({
          severity: 'error',
          summary: 'Error al actualizar prioridad',
          detail: err?.error?.message || 'No se pudo actualizar la prioridad de la etapa. Se restauró la prioridad anterior.'
        });
      }
    });
  }

  getPriorityCardClass(task: any): string {
    const p = (task?.priority || '').toLowerCase();
    if (p === 'alta') return 'priority-card-alta';
    if (p === 'media') return 'priority-card-media';
    if (p === 'baja') return 'priority-card-baja';
    return '';
  }

  onStageCustomStatusChange(req: any, hStage: any, newStatus: string | null) {
    if (!hStage?.canEditCustomStatus || !hStage?.stateId) return;
    const normalized = newStatus && String(newStatus).trim() ? String(newStatus).trim() : null;
    if ((hStage.customStatus || null) === normalized) return;

    const previousStatus = hStage.customStatus || null;
    hStage.customStatus = normalized;
    if (req && (Number(req.stateId) === Number(hStage.stateId) || hStage.status === 'Pending')) {
      req.customStatus = normalized;
    }

    this.savingStageStatusStateId.set(hStage.stateId);
    this.productionService.setStageCustomStatus(hStage.stateId, normalized).subscribe({
      next: (res) => {
        const saved = res?.customStatus ?? normalized;
        hStage.customStatus = saved;
        if (req && (Number(req.stateId) === Number(hStage.stateId) || hStage.status === 'Pending')) {
          req.customStatus = saved;
        }
        // Sincronizar también en la lista de tareas pendientes cargadas
        this.pendingTasks.update(tasks =>
          tasks.map(t => {
            if (Number(t.stateId) === Number(hStage.stateId)) {
              const updatedHistory = Array.isArray(t.historyStages)
                ? t.historyStages.map((hs: any) => Number(hs.stateId) === Number(hStage.stateId) ? { ...hs, customStatus: saved } : hs)
                : t.historyStages;
              return { ...t, customStatus: saved, historyStages: updatedHistory };
            }
            return t;
          })
        );
        this.savingStageStatusStateId.set(null);
        this.messageService.add({
          severity: 'success',
          summary: 'Estado actualizado',
          detail: saved ? `Estado de etapa guardado: "${saved}".` : 'Se limpió el estado de la etapa.',
          life: 2500
        });
      },
      error: (err) => {
        hStage.customStatus = previousStatus;
        if (req && (Number(req.stateId) === Number(hStage.stateId) || hStage.status === 'Pending')) {
          req.customStatus = previousStatus;
        }
        this.savingStageStatusStateId.set(null);
        this.messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: err?.error?.message || 'No se pudo guardar el estado de la etapa.'
        });
      }
    });
  }

  getPriorityBadgeClass(priority: string | null | undefined): string {
    const p = (priority || '').toLowerCase();
    if (p === 'alta') return 'priority-pill-alta';
    if (p === 'media') return 'priority-pill-media';
    if (p === 'baja') return 'priority-pill-baja';
    return '';
  }

  getPriorityIcon(priority: string | null | undefined): string {
    const p = (priority || '').toLowerCase();
    if (p === 'alta') return 'alert-circle';
    if (p === 'media') return 'clock';
    if (p === 'baja') return 'check-circle';
    return 'tag';
  }

  getPriorityLabel(priority: string | null | undefined): string {
    const p = (priority || '').toLowerCase();
    if (p === 'alta') return 'PRIORIDAD ALTA';
    if (p === 'media') return 'PRIORIDAD MEDIA';
    if (p === 'baja') return 'PRIORIDAD BAJA';
    return '';
  }

  getPriorityTagColorClass(task: any): string {
    const p = (task?.priority || '').toLowerCase();
    if (p === 'alta') return 'priority-tag-alta';
    if (p === 'media') return 'priority-tag-media';
    if (p === 'baja') return 'priority-tag-baja';
    return this.getFormIconColor(task);
  }

  getPriorityDotClass(task: any): string {
    const p = (task?.priority || '').toLowerCase();
    if (p === 'alta') return 'priority-dot-alta';
    if (p === 'media') return 'priority-dot-media';
    if (p === 'baja') return 'priority-dot-baja';
    return 'priority-dot-none';
  }

  getPriorityTooltip(task: any): string {
    if (!task?.canEditPriority) return '';
    if (task.priority) {
      return `Prioridad ${task.priority} (haz clic para cambiarla o quitarla)`;
    }
    return 'Haz clic para asignar prioridad a tu etapa';
  }

  getStatusSeverity(status: string): 'success' | 'info' | 'warn' | 'danger' | 'secondary' {
    if (!status) return 'secondary';
    const s = status.toLowerCase();
    if (s === 'approved' || s === 'completed') return 'success';
    if (s === 'in progress') return 'info';
    if (s === 'pending') return 'warn';
    if (s === 'rejected' || s === 'blocked' || s === 'deleted') return 'danger';
    return 'secondary';
  }

  getStatusLabel(status: string): string {
    if (!status) return 'Pendiente';
    switch (status) {
      case 'Completed': return 'Completado';
      case 'In Progress': return 'En Proceso';
      case 'Pending': return 'Pendiente';
      case 'Rejected': return 'Rechazado';
      case 'Approved': return 'Aprobado';
      case 'Draft': return 'Borrador';
      case 'Cancelled': return 'Cancelada';
      case 'Blocked': return 'Bloqueada';
      case 'Deleted': return 'Eliminada';
      default: return status;
    }
  }

  goToInbox() {
    this.router.navigate(['/requests-beta/inbox']);
  }

  goToAdmin() {
    if (!this.authService.canAdminForms()) {
      return;
    }
    this.router.navigate(['/requests-beta/admin']);
  }

  openHistory(request: ProductionRequest) {
    this.ref = this.dialogService.open(HistoryDialog, {
      header: `Historial de Cambios - ${request.name}`,
      width: '70%',
      contentStyle: { overflow: 'auto' },
      baseZIndex: 10000,
      maximizable: true,
      data: { id: request.id }
    });
  }

  openDetailDialog(request: ProductionRequest) {
    this.ref = this.dialogService.open(ProductionDetailDialogComponent, {
      header: 'Detalle de Solicitud',
      width: '50vw',
      contentStyle: { overflow: 'auto' },
      baseZIndex: 10000,
      maximizable: true,
      breakpoints: {
        '960px': '75vw',
        '640px': '90vw'
      },
      data: { request }
    });
  }

  openStageTransitionUploadDialog(request: ProductionRequest, nextStageId: string) {
    this.ref = this.dialogService.open(StageTransitionUploadDialogComponent, {
      header: 'Subir Archivos',
      width: '500px',
      contentStyle: { "overflow": "auto" },
      baseZIndex: 10000,
      data: { request, nextStageId }
    });

    if (this.ref) {
      this.ref.onClose.subscribe((result: any) => {
        if (result && result.success) {
          this.performMove(request, nextStageId);
        }
      });
    }
  }

  createRequest(request: Partial<ProductionRequest>) {
    this.productionService.createProductionRequest(request).subscribe({
      next: (newRequest) => {
        this.requests.update(current => [...current, newRequest]);
        this.messageService.add({ severity: 'success', summary: 'Success', detail: 'Request created' });
      },
      error: () => {
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to create request' });
      }
    });
  }

  updateRequest(id: number, request: Partial<ProductionRequest>) {
    this.productionService.updateProductionRequest(id, request).subscribe({
      next: (updatedRequest) => {
        this.requests.update(current => current.map(r => r.id === id ? updatedRequest : r));
        this.messageService.add({ severity: 'success', summary: 'Success', detail: 'Request updated' });
      },
      error: () => {
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to update request' });
      }
    });
  }

  openUploadDialog(request: ProductionRequest) {
    this.ref = this.dialogService.open(UploadDialogComponent, {
      header: 'Carga de Documentos (Orden de Compra)',
      width: '70%',
      contentStyle: { overflow: 'auto' },
      baseZIndex: 10000,
      maximizable: true,
      data: { request }
    });

    if (this.ref) {
      this.ref.onClose.subscribe((result: any) => {
        if (result && result.success) {
          this.performMove(request, 'consecutive_generation');
        }
      });
    }
  }

  openConsecutiveDialog(request: ProductionRequest) {
    this.ref = this.dialogService.open(ConsecutiveDialogComponent, {
      header: 'Generar Consecutivo',
      width: '400px',
      contentStyle: { "overflow": "auto" },
      baseZIndex: 10000,
      data: { request }
    });

    if (this.ref) {
      this.ref.onClose.subscribe((result: any) => {
        if (result && result.consecutive) {
          this.performMove(request, 'closed_won', { consecutive: result.consecutive });
        }
      });
    }
  }

  openAssignImplementationDialog(request: ProductionRequest) {
    this.ref = this.dialogService.open(AssignImplementationDialogComponent, {
      header: 'Asignar Implementación',
      width: '400px',
      contentStyle: { "overflow": "auto" },
      baseZIndex: 10000,
      data: { request }
    });

    if (this.ref) {
      this.ref.onClose.subscribe((result: any) => {
        if (result) {
          this.performMove(request, 'implementation', {
            unitAssigned: result.unit,
            assignedUserId: result.assignedUser
          });
        }
      });
    }
  }

  openMaterialRegisterListDialog(request: ProductionRequest) {
    this.ref = this.dialogService.open(MaterialRegisterListDialogComponent, {
      header: 'Gestión de Materiales',
      width: '800px',
      contentStyle: { "overflow": "auto" },
      baseZIndex: 10000,
      data: { request }
    });

    if (this.ref) {
      this.ref.onClose.subscribe(() => {
        this.loadRequests();
      });
    }
  }

  moveRequest(request: ProductionRequest) {
    const currentStage = request.stage;
    let nextStageId = '';

    const getBudget = (req: ProductionRequest): number => {
      const budgetStr = String(req.campaignDetail?.budget || '0');
      const cleanBudget = budgetStr.replace(/[^0-9]/g, '');
      return parseFloat(cleanBudget);
    };

    switch (currentStage) {
      case 'request':

        const budget = getBudget(request);
        if (budget < 50000000) {
          nextStageId = 'get_data';
        } else {
          nextStageId = 'create_proposal';
        }
        break;

      case 'quotation':

        const budgetQ = getBudget(request);
        if (budgetQ < 50000000) {
          nextStageId = 'get_data';
        } else {
          nextStageId = 'create_proposal';
        }
        break;

      case 'create_proposal':
        this.openStageTransitionUploadDialog(request, 'get_data');
        return;

      case 'get_data':
        this.openStageTransitionUploadDialog(request, 'in_sell');
        return;

      case 'in_sell':
        this.ref = this.dialogService.open(InSellActionDialogComponent, {
          header: 'Confirmar Venta',
          width: '400px',
          contentStyle: { "overflow": "auto" },
          baseZIndex: 10000
        });

        if (this.ref) {
          this.ref.onClose.subscribe((result: any) => {
            if (result && result.action) {
              if (result.action === 'sold') {
                this.openUploadDialog(request);
              } else if (result.action === 'not_sold') {
                this.performMove(request, 'completed');
              }

            }
          });
        }
        return;

      case 'closed_won':
        this.confirmationService.confirm({
          message: '¿Estás seguro de continuar a la etapa de Implementación?',
          header: 'Confirmación',
          icon: 'alert-triangle',
          acceptLabel: 'Sí, continuar',
          rejectLabel: 'Cancelar',
          accept: () => {
            this.openAssignImplementationDialog(request);
          }
        });
        return;

      case 'consecutive_generation':
        this.openConsecutiveDialog(request);
        return;

      case 'material_preparation':

        this.openAssignImplementationDialog(request);
        return;

      case 'implementation':
        this.openStageTransitionUploadDialog(request, 'customer_review');
        return;

      case 'customer_review':
        this.confirmationService.confirm({
          message: '¿Estás seguro de finalizar la solicitud y marcarla como completada?',
          header: 'Confirmación de Cierre',
          icon: 'check-circle',
          acceptLabel: 'Sí, finalizar',
          rejectLabel: 'Cancelar',
          accept: () => {
            this.performMove(request, 'completed');
          }
        });
        return;

      case 'val_materiales_mobile':
      case 'val_materiales_programatica':
      case 'val_materiales_red_plus':
        nextStageId = 'gestion_operativa';
        break;

      case 'gestion_operativa':
        nextStageId = 'cierre';
        break;

      case 'cierre':
        nextStageId = 'completed';
        break;

      case 'completed':
        return;

      default:

        const currentIndex = this.workflowStages.findIndex(s => s.id === request.stage);
        if (currentIndex !== -1 && currentIndex < this.workflowStages.length - 1) {
          nextStageId = String(this.workflowStages[currentIndex + 1].id);
        }
        break;
    }

    if (nextStageId) {
      this.performMove(request, nextStageId);
    }
  }

  selectCampaignType(stageId: string) {
    if (this.currentRequestProcessing) {
      this.performMove(this.currentRequestProcessing, stageId);
      this.campaignTypeSelectionVisible.set(false);
      this.currentRequestProcessing = null;
    }
  }

  performMove(request: ProductionRequest, nextStageId: string, data?: any) {
    this.isProcessingMove.set(true);
    this.productionService.moveRequest(request.id, nextStageId, data).subscribe({
      next: (updatedRequest) => {
        this.isProcessingMove.set(false);
        const stage = (typeof updatedRequest.status === 'string' ? updatedRequest.status : (updatedRequest.status as any)?.code) || updatedRequest.stage || 'request';
        const mappedRequest = { ...updatedRequest, stage };

        const nextStageLabel = this.getStageLabel(nextStageId);
        this.requests.update(current => current.map(r => r.id === request.id ? mappedRequest : r));
        this.messageService.add({ severity: 'success', summary: 'Success', detail: `Moved to ${nextStageLabel}` });
      },
      error: () => {
        this.isProcessingMove.set(false);
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to move request' });
      }
    });
  }

  getStageLabel(stageId: string): string {
    return this.workflowStages.find(s => s.id === stageId)?.label || stageId;
  }

  getStageSeverity(stageId: string): 'success' | 'info' | 'warn' | 'danger' | 'secondary' | 'contrast' | undefined {
    switch (stageId) {
      case 'completed': return 'success';
      case 'cierre': return 'success';
      case 'customer_review': return 'info';
      case 'gestion_operativa': return 'contrast';
      case 'val_materiales_mobile':
      case 'val_materiales_programatica':
      case 'val_materiales_red_plus':
        return 'secondary';
      case 'implementation': return 'warn';
      case 'material_preparation': return 'warn';
      case 'consecutive_generation': return 'info';
      case 'venta': return 'info';
      case 'obtener_datos': return 'danger';
      case 'create_proposal': return 'warn';
      case 'quotation': return 'warn';
      case 'request': return 'secondary';
      default: return 'info';
    }
  }

  async downloadFile(fileId: string, fileName: string) {
    try {
      await this.azureService.downloadSingleFile(fileId, fileName);
      this.messageService.add({ severity: 'success', summary: 'Success', detail: 'File downloaded' });
    } catch (error) {
      this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Failed to download file' });
    }
  }

  previewFileName = signal<string>('');
  private currentPreviewRawFile: any = null;

  private readonly PREVIEWABLE_EXTENSIONS = new Set([
    'jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg',
    'pdf',
    'mp4', 'webm', 'ogg', 'mov',
    'mp3', 'wav', 'aac', 'm4a',
    'txt', 'csv', 'json'
  ]);

  isPreviewableFile(file: any): boolean {
    if (!file) return false;
    const fileUrl = file.url || (typeof file === 'string' && (file.startsWith('http://') || file.startsWith('https://')) ? file : '');
    const fileName = file.name || (fileUrl ? decodeURIComponent(fileUrl.split('?')[0].split('/').pop() || '') : (typeof file === 'string' ? file : ''));
    const ext = (fileName.split('?')[0].split('.').pop() || '').toLowerCase();
    return this.PREVIEWABLE_EXTENSIONS.has(ext);
  }

  async previewOrDownloadStageFormFile(file: any, event?: Event) {
    if (event) {
      event.stopPropagation();
      event.preventDefault();
    }
    if (!file) return;

    if (!this.isPreviewableFile(file)) {
      return this.downloadStageFormFile(file, event);
    }

    const fileUrl = file.url || (typeof file === 'string' && (file.startsWith('http://') || file.startsWith('https://')) ? file : '');
    const fileName = file.name || (fileUrl ? decodeURIComponent(fileUrl.split('?')[0].split('/').pop() || 'archivo') : (typeof file === 'string' ? file : 'archivo'));
    const target = fileUrl || fileName;

    this.currentPreviewRawFile = file;
    this.previewFileName.set(fileName);
    this.previewFile.set(null);
    this.previewVisible.set(true);
    this.isPreviewLoading.set(true);

    try {
      const blob = await this.azureService.getBlobData(target, fileName);
      const fileObj = new File([blob], fileName, { type: blob.type });
      this.previewFile.set(fileObj);
    } catch (error) {
      console.warn('Error loading preview blob, falling back to direct download:', error);
      this.previewVisible.set(false);
      await this.downloadStageFormFile(file);
    } finally {
      this.isPreviewLoading.set(false);
    }
  }

  async openPreview(file: UploadedFile) {
    this.isPreviewLoading.set(true);
    try {
      this.previewFileName.set(file.name);
      const blob = await this.azureService.getBlobData(file.id, file.name);
      const fileObj = new File([blob], file.name, { type: blob.type });
      this.previewFile.set(fileObj);
      this.previewVisible.set(true);
    } catch (error) {
      this.messageService.add({ severity: 'error', summary: 'Error', detail: 'No se pudo cargar la vista previa del archivo' });
    } finally {
      this.isPreviewLoading.set(false);
    }
  }

  downloadPreviewFile() {
    const file = this.previewFile();
    if (file instanceof File) {
      const url = URL.createObjectURL(file);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      this.messageService.add({
        severity: 'success',
        summary: 'Éxito',
        detail: `Archivo ${file.name} descargado correctamente.`,
        life: 3000
      });
    } else if (this.currentPreviewRawFile) {
      this.downloadStageFormFile(this.currentPreviewRawFile);
    }
  }

  loadPendingTasks() {
    this.tasksLoadSub?.unsubscribe();
    const seq = ++this.tasksSeq;
    this.loadingTasks.set(true);
    const params = this.buildFilterParams(this.approvalsPage(), this.approvalsLimit());
    const priorities = this.filterPriority();
    if (priorities && priorities.length > 0) {
      params.priority = priorities;
    }
    this.tasksLoadSub = this.productionService.getPendingApprovals(params).subscribe({
      next: (res) => {
        if (seq !== this.tasksSeq) return;
        if (res && res.data) {
          this.pendingTasks.set(res.data);
          this.approvalsTotal.set(res.total || 0);
          this.recordKnownForms(res.data);
        } else if (Array.isArray(res)) {
          this.pendingTasks.set(res);
          this.approvalsTotal.set(res.length);
          this.recordKnownForms(res);
        }
        this.loadingTasks.set(false);
      },
      error: () => {
        if (seq !== this.tasksSeq) return;
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'No se pudieron cargar las aprobaciones pendientes.' });
        this.loadingTasks.set(false);
      }
    });
  }

  isCorrection(task: any): boolean {
    if (!task) return false;
    return task.submissionStatus === 'Rejected';
  }

  isPendingFormFill(task: any): boolean {
    if (!task) return false;
    return !!task.stageName?.startsWith('Llenar Formulario');
  }

  hasValue(val: any): boolean {
    if (val === undefined || val === null) return false;
    const s = String(val).trim();
    if (s === '' || s === '[]' || s === '""' || s === 'null') return false;
    if (s.startsWith('{') && s.endsWith('}')) {
      try {
        const parsed = JSON.parse(s);
        if (parsed && typeof parsed === 'object' && ('start' in parsed || 'end' in parsed)) {
          return !!(parsed.start || parsed.end);
        }
      } catch (e) {}
    }
    return true;
  }

  singleDateCache: Record<string, { raw: string; date: Date | null }> = {};
  dateRangeCache: Record<string, { raw: string; start: Date | null; end: Date | null }> = {};

  private parseDateStringToLocal(str: string | undefined | null): Date | null {
    if (!str || !String(str).trim()) return null;
    const s = String(str).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      const [y, m, d] = s.split('-').map(Number);
      return new Date(y, m - 1, d, 0, 0, 0, 0);
    }
    const match = s.match(/^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})/);
    if (match) {
      const [, y, m, d, hh, mm] = match;
      return new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), 0, 0);
    }
    const parsed = new Date(s);
    return isNaN(parsed.getTime()) ? null : parsed;
  }

  private formatLocalDate(date: Date | null | undefined, includeTime: boolean): string {
    if (!date || !(date instanceof Date) || isNaN(date.getTime())) return '';
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    if (!includeTime) {
      return `${yyyy}-${mm}-${dd}`;
    }
    const hh = String(date.getHours()).padStart(2, '0');
    const min = String(date.getMinutes()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
  }

  private formatDisplayDateStr(str: string | undefined | null): string {
    if (!str || !String(str).trim()) return '';
    const s = String(str).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      const [y, m, d] = s.split('-');
      return `${d}/${m}/${y}`;
    }
    const match = s.match(/^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})/);
    if (match) {
      const [, y, m, d, hh, mm] = match;
      return `${d}/${m}/${y} ${hh}:${mm}`;
    }
    return s;
  }

  getSingleDateValue(key: string, rawVal: any): Date | null {
    const rawStr = rawVal ? String(rawVal).trim() : '';
    const cached = this.singleDateCache[key];
    if (cached && cached.raw === rawStr) {
      return cached.date;
    }
    const date = this.parseDateStringToLocal(rawStr);
    this.singleDateCache[key] = { raw: rawStr, date };
    return date;
  }

  onSingleDateChange(key: string, dateVal: Date | null, includeTime: boolean, formScope: 'initial' | 'stage' | 'parent') {
    const formatted = this.formatLocalDate(dateVal, includeTime);
    this.singleDateCache[key] = { raw: formatted, date: dateVal };
    this.setFormValue(key, formatted, formScope);
  }

  getDateRangePart(key: string, part: 'start' | 'end', rawVal: any): Date | null {
    const rawStr = rawVal ? String(rawVal).trim() : '';
    const cached = this.dateRangeCache[key];
    if (cached && cached.raw === rawStr) {
      return cached[part];
    }
    let start: Date | null = null;
    let end: Date | null = null;
    if (rawStr) {
      try {
        const parsed = JSON.parse(rawStr);
        if (parsed && typeof parsed === 'object') {
          start = this.parseDateStringToLocal(parsed.start);
          end = this.parseDateStringToLocal(parsed.end);
        }
      } catch (e) {
        const parts = rawStr.split(/\s*(?:\||a|al|->|—)\s*/i);
        if (parts.length >= 2) {
          start = this.parseDateStringToLocal(parts[0]);
          end = this.parseDateStringToLocal(parts[1]);
        }
      }
    }
    this.dateRangeCache[key] = { raw: rawStr, start, end };
    return part === 'start' ? start : end;
  }

  onDateRangePartChange(key: string, part: 'start' | 'end', dateVal: Date | null, includeTime: boolean, formScope: 'initial' | 'stage' | 'parent', currentRawVal?: any) {
    const currentStart = part === 'start' ? dateVal : this.getDateRangePart(key, 'start', currentRawVal);
    let currentEnd = part === 'end' ? dateVal : this.getDateRangePart(key, 'end', currentRawVal);
    if (currentStart && currentEnd && currentEnd.getTime() < currentStart.getTime()) {
      currentEnd = new Date(currentStart.getTime());
    }
    const startStr = this.formatLocalDate(currentStart, includeTime);
    const endStr = this.formatLocalDate(currentEnd, includeTime);
    const serialized = (!startStr && !endStr) ? '' : JSON.stringify({ start: startStr, end: endStr });
    this.dateRangeCache[key] = { raw: serialized, start: currentStart, end: currentEnd };
    this.setFormValue(key, serialized, formScope);
  }

  isDateRangeIncomplete(val: any): boolean {
    if (!val || String(val).trim() === '') return true;
    try {
      const parsed = JSON.parse(String(val));
      return !parsed || !parsed.start || !parsed.end;
    } catch (e) {
      return true;
    }
  }

  isSectionHeaderVisible(values: any[], currentIndex: number): boolean {
    if (!values || currentIndex < 0 || currentIndex >= values.length) return false;
    for (let i = currentIndex + 1; i < values.length; i++) {
      const nextVal = values[i];
      if (nextVal.fieldType === 'section_header') {
        return false;
      }
      if (this.hasValue(nextVal.value)) {
        return true;
      }
    }
    return false;
  }

  formatValue(val: any): string {
    if (!val || val.value === undefined || val.value === null) return '';
    const rawValue = String(val.value);
    if (this.isMultiSelectValue(val.value)) {
      return this.parseMultiSelect(val.value).join(', ');
    }
    if (val.fieldType === 'date_range' || val.fieldType === 'datetime_range' || (rawValue.trim().startsWith('{') && rawValue.includes('"start"'))) {
      try {
        const parsed = JSON.parse(rawValue);
        if (parsed && typeof parsed === 'object' && ('start' in parsed || 'end' in parsed)) {
          const sDisp = this.formatDisplayDateStr(parsed.start);
          const eDisp = this.formatDisplayDateStr(parsed.end);
          if (sDisp && eDisp) return `Inicio: ${sDisp} — Fin: ${eDisp}`;
          return sDisp || eDisp || '';
        }
      } catch (e) {}
    }
    if (val.fieldType === 'date' || val.fieldType === 'datetime') {
      return this.formatDisplayDateStr(rawValue);
    }
    if (val.fieldType === 'number' || val.fieldType === 'decimal') {
      const format = val.metadata?.numberFormat || 'none';
      if (format === 'none') return rawValue;
      const num = Number(rawValue);
      if (isNaN(num)) return rawValue;
      if (format === 'currency_cop') {
        return new Intl.NumberFormat('es-CO', {
          style: 'currency',
          currency: 'COP',
          minimumFractionDigits: 0,
          maximumFractionDigits: 0
        }).format(num);
      }
      if (format === 'currency_usd') {
        return new Intl.NumberFormat('en-US', {
          style: 'currency',
          currency: 'USD',
          minimumFractionDigits: 2,
          maximumFractionDigits: 2
        }).format(num);
      }
      if (format === 'thousands_dot') {
        return new Intl.NumberFormat('de-DE', {
          minimumFractionDigits: 0,
          maximumFractionDigits: 0
        }).format(num);
      }
      if (format === 'thousands_comma') {
        return new Intl.NumberFormat('en-US', {
          minimumFractionDigits: 0,
          maximumFractionDigits: 0
        }).format(num);
      }
    }
    return rawValue;
  }

  formatCardValue(cf: any): string {
    if (!cf || cf.value === undefined || cf.value === null || cf.value === '') return '';
    const raw = String(cf.value).trim();
    if ((raw.startsWith('[') && raw.endsWith(']')) || (raw.startsWith('{') && raw.endsWith('}'))) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          if (parsed.length > 0 && parsed[0]?.name && (parsed[0]?.url || parsed[0]?.size)) {
            return parsed.map((f: any) => f.name).join(', ');
          }
          if (parsed.length > 0 && typeof parsed[0] === 'object') {
            return `${parsed.length} ítem(s)`;
          }
          return parsed.join(', ');
        }
        if (parsed && typeof parsed === 'object' && ('start' in parsed || 'end' in parsed)) {
          const sDisp = this.formatDisplayDateStr(parsed.start);
          const eDisp = this.formatDisplayDateStr(parsed.end);
          if (sDisp && eDisp) return `${sDisp} → ${eDisp}`;
          return sDisp || eDisp || '';
        }
      } catch (e) {}
    }
    return this.formatValue(cf);
  }

  toNumber(val: any): number | null {
    if (val === undefined || val === null || String(val).trim() === '') return null;
    const num = Number(val);
    return isNaN(num) ? null : num;
  }

  setFormValue(key: string, val: any, type: 'initial' | 'stage' | 'parent') {
    const stringVal = val !== null && val !== undefined ? String(val) : '';
    if (type === 'initial') {
      const values = this.initialFormValues();
      values[key] = stringVal;
      this.initialFormValues.set({ ...values });
      this.recalculateInitialFormulas();
    } else if (type === 'stage') {
      this.stageFormValues[key] = stringVal;
      this.recalculateStageFormulas();
    } else if (type === 'parent') {
      this.stageFormValues[key] = stringVal;
      this.recalculateParentFormulas();
    }
  }

  commentTempFiles = signal<File[]>([]);

  openActionDialog(task: any) {
    console.log('Task selected in dashboard inbox:', task);
    this.selectedTask.set(task);
    this.comments.set('');
    this.commentTempFiles.set([]);
    this.stageTempFiles = {};
    this.chosenNextAssignee = null;
    this.chosenMemberUserId = null;
    if (task?.allowChooseNextStageAssignee && task?.nextStageAssigneeOptions?.length > 0) {
      if (task.nextStageAssigneeOptions.length === 1) {
        this.chosenNextAssignee = task.nextStageAssigneeOptions[0];
      }
      if (task.previousNextStageAssigneeUserId) {
        const prevUserId = Number(task.previousNextStageAssigneeUserId);
        const directMatch = task.nextStageAssigneeOptions.find(
          (opt: any) => opt.type === 'specific_user' && Number(opt.userId) === prevUserId
        );
        if (directMatch) {
          this.chosenNextAssignee = directMatch;
        } else {
          const memberMatch = task.nextStageAssigneeOptions.find(
            (opt: any) =>
              (opt.type === 'team_members' || opt.type === 'subteam_members') &&
              Array.isArray(opt.members) &&
              opt.members.some((m: any) => Number(m.id) === prevUserId)
          );
          if (memberMatch) {
            this.chosenNextAssignee = memberMatch;
            this.chosenMemberUserId = prevUserId;
          }
        }
      }
    }
    this.stageFormFields.set([]);
    this.stageFormValues = {};
    this.showActionDialog.set(true);

    if (task && task.parentValues) {
      const groupsMap = new Map<string, any[]>();
      (task.parentValues || []).forEach((v: any) => {
        const formName = v.formName || 'Inicial';
        if (!groupsMap.has(formName)) {
          groupsMap.set(formName, []);
        }
        groupsMap.get(formName)!.push(v);
      });
      const groups = Array.from(groupsMap.entries()).map(([formName, values]) => ({
        formName,
        values
      }));
      this.parentFormGroups.set(groups);
    } else {
      this.parentFormGroups.set([]);
    }

    const isCorr = this.isCorrection(task);

    if (task && task.parentForms && task.parentForms.length > 0) {
      const initialValues: Record<string, string> = {};
      task.parentForms.forEach((form: any) => {
        form.fields.forEach((f: any) => {
          initialValues[form.formId + '_' + f.name] = f.value || '';
          if (f.type === 'dynamic_list') {
            this.initDynamicListField(form.formId + '_' + f.name, f.value || '');
          }
          if (f.type === 'multiselect') {
            this.initMultiselectField(form.formId + '_' + f.name, f.value || '');
          }
        });
      });
      this.stageFormValues = initialValues;
      this.stageFormFields.set([]);
      this.loadingStageFields.set(false);
      this.recalculateParentFormulas();
    } else if (task.formIdToFill === -1) {
      this.loadingStageFields.set(false);
      this.stageFormFields.set([]);
      const autoSelectedIds: number[] = [];
      const initialValues: Record<string, string> = {};
      if (task.availableMultiForms && task.availableMultiForms.length > 0) {
        const rawMap = task.submittedValuesRaw || {};
        task.availableMultiForms.forEach((frm: any) => {
          let hasPreloadedValInForm = false;
          (frm.fields || []).forEach((f: any) => {
            const key = frm.formId + '_' + f.name;
            const formScopedVal = rawMap[key];
            const fieldIdVal = f.id ? rawMap['field_' + f.id] : undefined;
            const prevVal = formScopedVal !== undefined
              ? formScopedVal
              : (fieldIdVal !== undefined ? fieldIdVal : (rawMap[f.name] ?? ''));
            if (formScopedVal !== undefined && String(formScopedVal).trim() !== '') {
              hasPreloadedValInForm = true;
            }
            if (prevVal !== '') {
              initialValues[key] = prevVal;
            } else if (f.defaultValueExpression) {
              initialValues[key] = this.evaluateDefaultValueExpression(f);
            } else {
              initialValues[key] = '';
            }
            if (f.type === 'dynamic_list') {
              this.initDynamicListField(key, initialValues[key]);
            }
            if (f.type === 'multiselect') {
              this.initMultiselectField(key, initialValues[key]);
            }
          });
          if (hasPreloadedValInForm && !autoSelectedIds.includes(frm.formId)) {
            autoSelectedIds.push(frm.formId);
          }
        });
      }
      this.selectedMultiFormIds.set(autoSelectedIds);
      this.stageFormValues = initialValues;
    } else if (task.formIdToFill) {
      this.loadingStageFields.set(true);
      this.productionService.getDynamicFormFields(task.formIdToFill).subscribe({
        next: (fields) => {
          const initialValues: Record<string, string> = {};
          const rawMap = task.submittedValuesRaw || {};
          fields.forEach(f => {
            if (f.metadata && typeof f.metadata === 'string') {
              try { f.metadata = JSON.parse(f.metadata); } catch(e){}
            }
            const formScopedKey = `${task.formIdToFill}_${f.name}`;
            const fieldIdKey = f.id ? `field_${f.id}` : '';
            const prevVal = rawMap[formScopedKey] !== undefined
              ? rawMap[formScopedKey]
              : (fieldIdKey && rawMap[fieldIdKey] !== undefined ? rawMap[fieldIdKey] : (rawMap[f.name] ?? ''));
            if (prevVal !== '') {
              initialValues[f.name] = prevVal;
            } else if (f.defaultValueExpression) {
              initialValues[f.name] = this.evaluateDefaultValueExpression(f);
            } else {
              initialValues[f.name] = '';
            }

            if (f.type === 'dynamic_list') {
              this.initDynamicListField(f.name, initialValues[f.name]);
            }
            if (f.type === 'multiselect') {
              this.initMultiselectField(f.name, initialValues[f.name]);
            }
          });

          this.stageFormValues = initialValues;
          this.stageFormFields.set(fields);
          this.loadingStageFields.set(false);
          this.recalculateStageFormulas();
        },
        error: () => {
          this.messageService.add({ severity: 'error', summary: 'Error', detail: 'No se pudieron cargar los campos requeridos para esta etapa.' });
          this.loadingStageFields.set(false);
        }
      });
    }
  }

  onChosenNextAssigneeChange() {
    this.chosenMemberUserId = null;
  }

  selectedMultiFormIds = signal<number[]>([]);

  isMultiFormSelected(formId: number): boolean {
    return this.selectedMultiFormIds().includes(formId);
  }

  isMultiFormDisabled(formId: number): boolean {
    const task = this.selectedTask();
    if (!task) return false;
    const max = task.maxSelectedForms;
    if (!max || max <= 0) return false;
    const isSelected = this.isMultiFormSelected(formId);
    if (isSelected) return false;
    return this.selectedMultiFormIds().length >= max;
  }

  toggleMultiFormSelection(formId: number) {
    const current = this.selectedMultiFormIds();
    if (current.includes(formId)) {
      this.selectedMultiFormIds.set(current.filter(id => id !== formId));
    } else {
      const task = this.selectedTask();
      const max = task?.maxSelectedForms;
      if (max && max > 0 && current.length >= max) {
        this.messageService.add({
          severity: 'warn',
          summary: 'Límite de selección',
          detail: `Solo puedes seleccionar un máximo de ${max} opción(es) en esta etapa.`
        });
        return;
      }
      this.selectedMultiFormIds.set([...current, formId]);
    }
  }

  getSelectedMultiForms(): any[] {
    const task = this.selectedTask();
    if (!task || !task.availableMultiForms) return [];
    return task.availableMultiForms.filter((f: any) => this.selectedMultiFormIds().includes(f.formId));
  }

  processAction(action: 'approve' | 'reject') {
    const task = this.selectedTask();
    const notes = this.comments();
    const isCorr = this.isCorrection(task);

    if (action === 'reject' && (!notes || !notes.trim())) {
      this.messageService.add({ severity: 'error', summary: 'Validación', detail: 'Debe ingresar un comentario para justificar el rechazo.' });
      return;
    }

    if (action === 'approve' && !isCorr && task?.requireCommentOnApprove && (!notes || !notes.trim())) {
      this.messageService.add({ severity: 'error', summary: 'Validación', detail: 'Debe ingresar un comentario para aprobar esta etapa.' });
      return;
    }

    if (action === 'approve') {
      if (task.parentForms && task.parentForms.length > 0) {
        for (const frm of task.parentForms) {
          for (const field of frm.fields) {
            if (field.isRequired && field.type !== 'section_header' && this.isFieldVisible(field, frm.fields, this.stageFormValues, frm.formId)) {
              const key = frm.formId + '_' + field.name;
              if (field.type === 'file') {
                const files = this.getStageSelectedFiles(key);
                const val = this.stageFormValues[key];
                const hasUploaded = this.getStageUploadedFiles(val).length > 0;
                if (files.length === 0 && !hasUploaded) {
                  this.messageService.add({
                    severity: 'error',
                    summary: 'Validación',
                    detail: `En "${frm.formName}", el campo "${field.label}" requiere cargar al menos un archivo.`
                  });
                  return;
                }
              } else if (field.type === 'date_range' || field.type === 'datetime_range') {
                const val = this.stageFormValues[key];
                if (this.isDateRangeIncomplete(val)) {
                  this.messageService.add({
                    severity: 'error',
                    summary: 'Validación',
                    detail: `En "${frm.formName}", el campo "${field.label}" requiere seleccionar tanto la fecha de inicio como la fecha de fin.`
                  });
                  return;
                }
              } else {
                const val = this.stageFormValues[key];
                if (val === undefined || val === null || String(val).trim() === '') {
                  this.messageService.add({
                    severity: 'error',
                    summary: 'Validación',
                    detail: `En "${frm.formName}", el campo "${field.label}" es requerido.`
                  });
                  return;
                }
              }
            }
          }
        }
      } else if (task.formIdToFill === -1) {
        if (this.selectedMultiFormIds().length === 0) {
          this.messageService.add({
            severity: 'error',
            summary: 'Validación',
            detail: 'Debe seleccionar al menos un formulario para diligenciar en esta etapa.'
          });
          return;
        }
        const selectedForms = this.getSelectedMultiForms();
        for (const frm of selectedForms) {
          for (const field of frm.fields) {
            if (field.isRequired && field.type !== 'section_header' && this.isFieldVisible(field, frm.fields, this.stageFormValues, frm.formId)) {
              const key = frm.formId + '_' + field.name;
              if (field.type === 'file') {
                const files = this.getStageSelectedFiles(key);
                const val = this.stageFormValues[key];
                const hasUploaded = this.getStageUploadedFiles(val).length > 0;
                if (files.length === 0 && !hasUploaded) {
                  this.messageService.add({
                    severity: 'error',
                    summary: 'Validación',
                    detail: `En "${frm.formName}", el campo "${field.label}" requiere cargar al menos un archivo.`
                  });
                  return;
                }
              } else if (field.type === 'date_range' || field.type === 'datetime_range') {
                const val = this.stageFormValues[key];
                if (this.isDateRangeIncomplete(val)) {
                  this.messageService.add({
                    severity: 'error',
                    summary: 'Validación',
                    detail: `En "${frm.formName}", el campo "${field.label}" requiere seleccionar tanto la fecha de inicio como la fecha de fin.`
                  });
                  return;
                }
              } else {
                const val = this.stageFormValues[key];
                if (val === undefined || val === null || String(val).trim() === '') {
                  this.messageService.add({
                    severity: 'error',
                    summary: 'Validación',
                    detail: `En "${frm.formName}", el campo "${field.label}" es requerido.`
                  });
                  return;
                }
              }
            }
          }
        }
      } else if (task.formIdToFill) {
        const fields = this.stageFormFields();
        for (const field of fields) {
          if (field.isRequired && field.type !== 'section_header' && this.isFieldVisible(field, fields, this.stageFormValues)) {
            if (field.type === 'file') {
              const files = this.getStageSelectedFiles(field.name);
              const val = this.stageFormValues[field.name];
              const hasUploaded = this.getStageUploadedFiles(val).length > 0;
              if (files.length === 0 && !hasUploaded) {
                this.messageService.add({
                  severity: 'error',
                  summary: 'Validación',
                  detail: `El campo "${field.label}" requiere cargar al menos un archivo.`
                });
                return;
              }
            } else if (field.type === 'date_range' || field.type === 'datetime_range') {
              const val = this.stageFormValues[field.name];
              if (this.isDateRangeIncomplete(val)) {
                this.messageService.add({
                  severity: 'error',
                  summary: 'Validación',
                  detail: `El campo "${field.label}" requiere seleccionar tanto la fecha de inicio como la fecha de fin.`
                });
                return;
              }
            } else {
              const val = this.stageFormValues[field.name];
              if (val === undefined || val === null || String(val).trim() === '') {
                this.messageService.add({
                  severity: 'error',
                  summary: 'Validación',
                  detail: `El campo "${field.label}" es requerido para continuar.`
                });
                return;
              }
            }
          }
        }
      }
    }

    if (action === 'approve' && !this.isCorrection(task) && task.allowChooseNextStageAssignee && task.nextStageAssigneeOptions?.length > 0 && !task.isFinalStage) {
      if (!this.chosenNextAssignee) {
        this.messageService.add({
          severity: 'error',
          summary: 'Validación',
          detail: 'Debes seleccionar a quién se le asignará la siguiente etapa.'
        });
        return;
      }
      if ((this.chosenNextAssignee.type === 'team_members' || this.chosenNextAssignee.type === 'subteam_members') && !this.chosenMemberUserId) {
        this.messageService.add({
          severity: 'error',
          summary: 'Validación',
          detail: 'Debes seleccionar el integrante del equipo o subequipo a quien se asignará la siguiente etapa.'
        });
        return;
      }
    }

    this.uploadStageFilesAndAction(task, action, notes);
  }

  getCommentAllowedExtensions(task: any): string[] {
    const raw = task?.commentAllowedFormats;
    if (!raw || typeof raw !== 'string' || !raw.trim()) return [];
    return raw
      .split(/[,;]+/)
      .map((ext: string) => ext.trim().toLowerCase())
      .filter((ext: string) => ext.length > 0 && ext !== '*')
      .map((ext: string) => (ext.startsWith('.') ? ext : `.${ext}`));
  }

  onCommentFileSelected(event: any) {
    const files: FileList = event.target.files;
    if (!files || files.length === 0) return;

    const task = this.selectedTask();
    const maxMB = task?.commentMaxFileSizeMB ? Number(task.commentMaxFileSizeMB) : null;
    const allowedExtensions = this.getCommentAllowedExtensions(task);
    const currentList = [...this.commentTempFiles()];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (allowedExtensions.length > 0) {
        const lowerName = (file.name || '').toLowerCase();
        const matches = allowedExtensions.some((ext) => lowerName.endsWith(ext));
        if (!matches) {
          this.messageService.add({
            severity: 'error',
            summary: 'Formato no permitido',
            detail: `El archivo "${file.name}" no tiene un formato permitido en esta etapa (${allowedExtensions.join(', ')}).`
          });
          continue;
        }
      }
      if (maxMB && maxMB > 0 && file.size > maxMB * 1024 * 1024) {
        this.messageService.add({
          severity: 'error',
          summary: 'Archivo muy grande',
          detail: `El archivo "${file.name}" supera el peso máximo permitido de ${maxMB}MB en esta etapa.`
        });
        continue;
      }
      currentList.push(file);
    }

    this.commentTempFiles.set(currentList);
    event.target.value = '';
  }

  removeCommentSelectedFile(index: number) {
    const current = [...this.commentTempFiles()];
    current.splice(index, 1);
    this.commentTempFiles.set(current);
  }

  async addCommentOnly() {
    const task = this.selectedTask();
    const notes = this.comments() || '';
    const filesToUpload = this.commentTempFiles();
    if (!notes.trim() && filesToUpload.length === 0) {
      this.messageService.add({ severity: 'error', summary: 'Validación', detail: 'Debe ingresar un comentario o adjuntar al menos un archivo.' });
      return;
    }

    this.loadingAction.set(true);
    const uploadedAttachments: { name: string; url: string }[] = [];
    for (const file of filesToUpload) {
      const folderPath = `dynamic-submissions/task_${task.stateId}/comments`;
      const res = await this.azureService.uploadFile(file, { containerName: 'private', folderPath });
      if (res.success && res.url) {
        uploadedAttachments.push({ name: file.name, url: res.url });
      } else {
        this.messageService.add({
          severity: 'error',
          summary: 'Error de carga',
          detail: `No se pudo subir el archivo adjunto: ${file.name}. ${res.error || ''}`
        });
        this.loadingAction.set(false);
        return;
      }
    }

    this.productionService.addApprovalComment(
      task.stateId,
      notes,
      uploadedAttachments.length > 0 ? uploadedAttachments : undefined
    ).subscribe({
      next: (saved) => {
        this.messageService.add({ severity: 'success', summary: 'Éxito', detail: 'Comentario guardado.' });
        const updatedHistoryStages = Array.isArray(task.historyStages)
          ? task.historyStages.map((hs: any) =>
              hs.stateId === task.stateId
                ? { ...hs, comments: [...(hs.comments || []), saved] }
                : hs
            )
          : [];
        this.selectedTask.set({
          ...task,
          comments: [...(task.comments || []), saved],
          historyStages: updatedHistoryStages
        });
        this.comments.set('');
        this.commentTempFiles.set([]);
        this.loadPendingTasks();
        this.loadingAction.set(false);
      },
      error: () => {
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Ocurrió un error al guardar el comentario.' });
        this.loadingAction.set(false);
      }
    });
  }

  onStageFileSelected(event: any, field: any) {
    const files: FileList = event.target.files;
    if (!files || files.length === 0) return;

    const maxCount = field.metadata?.maxFileCount || 1;
    const maxMB = field.metadata?.maxFileSize || 10;
    const allowed = field.metadata?.allowedFormats ? field.metadata.allowedFormats.toLowerCase().split(',') : [];

    const currentList = this.stageTempFiles[field.name] || [];
    const newList = [...currentList];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];

      if (newList.length >= maxCount) {
        this.messageService.add({ severity: 'warn', summary: 'Límite excedido', detail: `Solo se permiten máximo ${maxCount} archivos en el campo "${field.label}".` });
        break;
      }

      if (file.size > maxMB * 1024 * 1024) {
        this.messageService.add({ severity: 'error', summary: 'Archivo muy grande', detail: `El archivo "${file.name}" supera el peso máximo permitido de ${maxMB}MB.` });
        continue;
      }

      const ext = file.name.substring(file.name.lastIndexOf('.')).toLowerCase();
      if (allowed.length > 0 && !allowed.includes(ext)) {
        this.messageService.add({ severity: 'error', summary: 'Formato no permitido', detail: `El formato de "${file.name}" no está permitido. Formatos aceptados: ${field.metadata.allowedFormats}.` });
        continue;
      }

      newList.push(file);
    }

    this.stageTempFiles[field.name] = newList;
    event.target.value = '';
  }

  onParentFileSelected(event: any, formId: number, field: any) {
    const files: FileList = event.target.files;
    if (!files || files.length === 0) return;

    const maxCount = field.metadata?.maxFileCount || 1;
    const maxMB = field.metadata?.maxFileSize || 10;
    const allowed = field.metadata?.allowedFormats ? field.metadata.allowedFormats.toLowerCase().split(',') : [];

    const fileKey = formId + '_' + field.name;
    const currentList = this.stageTempFiles[fileKey] || [];
    const newList = [...currentList];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];

      if (newList.length >= maxCount) {
        this.messageService.add({ severity: 'warn', summary: 'Límite excedido', detail: `Solo se permiten máximo ${maxCount} archivos en el campo "${field.label}".` });
        break;
      }

      if (file.size > maxMB * 1024 * 1024) {
        this.messageService.add({ severity: 'error', summary: 'Archivo muy grande', detail: `El archivo "${file.name}" supera el peso máximo permitido de ${maxMB}MB.` });
        continue;
      }

      const ext = file.name.substring(file.name.lastIndexOf('.')).toLowerCase();
      if (allowed.length > 0 && !allowed.includes(ext)) {
        this.messageService.add({ severity: 'error', summary: 'Formato no permitido', detail: `El formato de "${file.name}" no está permitido. Formatos aceptados: ${field.metadata.allowedFormats}.` });
        continue;
      }

      newList.push(file);
    }

    this.stageTempFiles[fileKey] = newList;
    event.target.value = '';
  }

  getStageSelectedFiles(fieldName: string): File[] {
    return this.stageTempFiles[fieldName] || [];
  }

  removeStageSelectedFile(fieldName: string, index: number) {
    const current = this.stageTempFiles[fieldName] || [];
    current.splice(index, 1);
    this.stageTempFiles[fieldName] = current;
  }

  removeStageUploadedFile(fieldKey: string, index: number) {
    const currentVal = this.stageFormValues[fieldKey];
    const list = [...this.getStageUploadedFiles(currentVal)];
    if (index >= 0 && index < list.length) {
      list.splice(index, 1);
      this.stageFormValues[fieldKey] = list.length > 0 ? JSON.stringify(list) : '';
    }
  }

  private downloadingFileKeys = new Set<string>();

  getStageUploadedFiles(valueStr: any): any[] {
    if (!valueStr) return [];
    if (Array.isArray(valueStr)) return valueStr;
    if (typeof valueStr === 'object') return [valueStr];
    try {
      const parsed = typeof valueStr === 'string' && (valueStr.startsWith('[') || valueStr.startsWith('{')) ? JSON.parse(valueStr) : null;
      if (Array.isArray(parsed)) return parsed;
      if (parsed && typeof parsed === 'object') return [parsed];
    } catch (e) {}

    if (typeof valueStr === 'string' && valueStr.trim()) {
      const parts = valueStr.split(',');
      return parts.map(p => {
        const item = p.trim();
        if (item.startsWith('http://') || item.startsWith('https://')) {
          const fileName = decodeURIComponent(item.split('?')[0].split('/').pop() || 'archivo');
          return { name: fileName, url: item };
        }
        return { name: item, url: item };
      });
    }
    return [];
  }

  async downloadStageFormFile(file: any, event?: Event) {
    if (event) {
      event.stopPropagation();
      event.preventDefault();
    }
    if (!file) return;

    const fileUrl = file.url || (typeof file === 'string' && (file.startsWith('http://') || file.startsWith('https://')) ? file : '');
    const fileName = file.name || (fileUrl ? decodeURIComponent(fileUrl.split('?')[0].split('/').pop() || 'archivo') : (typeof file === 'string' ? file : 'archivo'));
    const target = fileUrl || fileName;

    if (this.downloadingFileKeys.has(target)) return;
    this.downloadingFileKeys.add(target);

    this.messageService.add({
      severity: 'info',
      summary: 'Descargando',
      detail: `Iniciando descarga de ${fileName}...`,
      life: 2500
    });

    try {
      await this.azureService.downloadSingleFile(target, fileName);
      this.messageService.add({
        severity: 'success',
        summary: 'Éxito',
        detail: `Archivo ${fileName} descargado correctamente.`,
        life: 3000
      });
    } catch (err: any) {
      console.warn('downloadSingleFile error, trying window.open fallback:', err);
      if (fileUrl) {
        window.open(fileUrl, '_blank');
      } else {
        this.messageService.add({
          severity: 'error',
          summary: 'Error al descargar',
          detail: `No se pudo descargar el archivo: ${err?.message || 'Error de almacenamiento'}`
        });
      }
    } finally {
      this.downloadingFileKeys.delete(target);
    }
  }

  isFileListValue(value: string): boolean {
    if (!value) return false;
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) && parsed.length > 0 && (parsed[0].url !== undefined || parsed[0].name !== undefined);
    } catch(e) {
      if (typeof value === 'string' && (value.includes('.blob.core.windows.net') || value.startsWith('http://') || value.startsWith('https://'))) {
        return true;
      }
      return false;
    }
  }

  private multiSelectCache = new Map<string, string[]>();

  isMultiSelectValue(val: any): boolean {
    if (!val) return false;
    if (this.isFileListValue(val) || this.isDynamicListValue(val)) return false;
    if (Array.isArray(val)) {
      return val.length > 0 && val.every(item => typeof item === 'string' || typeof item === 'number');
    }
    if (typeof val !== 'string') return false;
    const trimmed = val.trim();
    if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) return false;
    const items = this.parseMultiSelect(val);
    return items.length > 0;
  }

  parseMultiSelect(val: any): string[] {
    if (!val) return [];
    if (Array.isArray(val)) {
      return val.map(item => String(item).trim()).filter(Boolean);
    }
    if (typeof val !== 'string') return [];
    if (this.multiSelectCache.has(val)) {
      return this.multiSelectCache.get(val)!;
    }
    const raw = val.trim();
    if (raw.startsWith('[') && raw.endsWith(']')) {
      try {
        let clean = raw;
        if (clean.includes('""')) {
          clean = clean.replace(/""/g, '"');
        }
        const parsed = JSON.parse(clean);
        if (Array.isArray(parsed)) {
          if (parsed.length > 0 && typeof parsed[0] === 'object' && parsed[0] !== null) {
            return [];
          }
          const res = parsed.map(item => String(item).trim()).filter(Boolean);
          this.multiSelectCache.set(val, res);
          return res;
        }
      } catch (e) {
        const inner = raw.slice(1, -1);
        const parts = inner.split(',').map(s => s.replace(/^["'\s]+|["'\s]+$/g, '').trim()).filter(Boolean);
        this.multiSelectCache.set(val, parts);
        return parts;
      }
    }
    return [];
  }

  async uploadStageFilesAndAction(task: any, action: 'approve' | 'reject', notes: string) {
    this.loadingAction.set(true);

    if (action === 'approve') {
      const fields = this.stageFormFields();
      for (const field of fields) {
        if (field.type === 'file') {
          const filesToUpload = this.stageTempFiles[field.name] || [];
          if (filesToUpload.length > 0) {
            const uploadResults = [];
            for (const file of filesToUpload) {
              const folderPath = `dynamic-submissions/task_${task.stateId}/${field.name}`;
              const res = await this.azureService.uploadFile(file, { containerName: 'private', folderPath });
              if (res.success) {
                uploadResults.push({ name: file.name, url: res.url });
              } else {
                this.messageService.add({ severity: 'error', summary: 'Error de carga', detail: `No se pudo subir el archivo: ${file.name}. ${res.error}` });
                this.loadingAction.set(false);
                return;
              }
            }
            const maxCount = field.metadata?.maxFileCount || 1;
            const existingUploaded = maxCount > 1 ? this.getStageUploadedFiles(this.stageFormValues[field.name]) : [];
            this.stageFormValues[field.name] = JSON.stringify([...existingUploaded, ...uploadResults].slice(0, maxCount));
          }
        }
      }

      const parentForms = task.parentForms || [];
      for (const form of parentForms) {
        for (const field of form.fields) {
          if (field.type === 'file') {
            const fileKey = form.formId + '_' + field.name;
            const filesToUpload = this.stageTempFiles[fileKey] || [];
            if (filesToUpload.length > 0) {
              const uploadResults = [];
              for (const file of filesToUpload) {
                const folderPath = `dynamic-submissions/task_${task.stateId}/${field.name}`;
                const res = await this.azureService.uploadFile(file, { containerName: 'private', folderPath });
                if (res.success) {
                  uploadResults.push({ name: file.name, url: res.url });
                } else {
                  this.messageService.add({ severity: 'error', summary: 'Error de carga', detail: `No se pudo subir el archivo: ${file.name}. ${res.error}` });
                  this.loadingAction.set(false);
                  return;
                }
              }
              const maxCount = field.metadata?.maxFileCount || 1;
              const existingUploaded = maxCount > 1 ? this.getStageUploadedFiles(this.stageFormValues[fileKey]) : [];
              this.stageFormValues[fileKey] = JSON.stringify([...existingUploaded, ...uploadResults].slice(0, maxCount));
            }
          }
        }
      }

      if (task.formIdToFill === -1 && this.getSelectedMultiForms().length > 0) {
        for (const mForm of this.getSelectedMultiForms()) {
          for (const field of mForm.fields) {
            if (field.type === 'file') {
              const fileKey = mForm.formId + '_' + field.name;
              const filesToUpload = this.stageTempFiles[fileKey] || [];
              if (filesToUpload.length > 0) {
                const uploadResults = [];
                for (const file of filesToUpload) {
                  const folderPath = `dynamic-submissions/task_${task.stateId}/${field.name}`;
                  const res = await this.azureService.uploadFile(file, { containerName: 'private', folderPath });
                  if (res.success) {
                    uploadResults.push({ name: file.name, url: res.url });
                  } else {
                    this.messageService.add({ severity: 'error', summary: 'Error de carga', detail: `No se pudo subir el archivo: ${file.name}. ${res.error}` });
                    this.loadingAction.set(false);
                    return;
                  }
                }
                const maxCount = field.metadata?.maxFileCount || 1;
                const existingUploaded = maxCount > 1 ? this.getStageUploadedFiles(this.stageFormValues[fileKey]) : [];
                this.stageFormValues[fileKey] = JSON.stringify([...existingUploaded, ...uploadResults].slice(0, maxCount));
              }
            }
          }
        }
      }
    }

    const commentFiles = this.commentTempFiles();
    const uploadedCommentAttachments: { name: string; url: string }[] = [];
    for (const file of commentFiles) {
      const folderPath = `dynamic-submissions/task_${task.stateId}/comments`;
      const res = await this.azureService.uploadFile(file, { containerName: 'private', folderPath });
      if (res.success && res.url) {
        uploadedCommentAttachments.push({ name: file.name, url: res.url });
      } else {
        this.messageService.add({
          severity: 'error',
          summary: 'Error de carga',
          detail: `No se pudo subir el adjunto del comentario: ${file.name}. ${res.error || ''}`
        });
        this.loadingAction.set(false);
        return;
      }
    }

    const nextAssigneePayload = (action === 'approve' && this.chosenNextAssignee)
      ? { ...this.chosenNextAssignee, selectedUserId: this.chosenMemberUserId }
      : undefined;

    this.productionService.actionApproval(
      task.stateId,
      action,
      notes,
      action === 'approve' ? this.stageFormValues : undefined,
      undefined,
      nextAssigneePayload,
      uploadedCommentAttachments.length > 0 ? uploadedCommentAttachments : undefined
    ).subscribe({
      next: (res) => {
        this.stageTempFiles = {};
        this.comments.set('');
        this.commentTempFiles.set([]);
        this.chosenNextAssignee = null;
        this.chosenMemberUserId = null;
        this.showActionDialog.set(false);
        this.loadPendingTasks();
        this.loadRequests();
        this.loadingAction.set(false);

        this.messageService.add({
          severity: 'success',
          summary: 'Éxito',
          detail: action === 'approve' ? (this.isCorrection(task) ? 'Corrección enviada con éxito.' : 'Solicitud aprobada con éxito.') : 'Solicitud rechazada/devuelta.'
        });
      },
      error: () => {
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'Ocurrió un error al procesar la acción.' });
        this.loadingAction.set(false);
      }
    });
  }

  viewSubmissionDetails(submissionId: number) {
    this.selectedDetails.set(null);
    this.detailsParentFormGroups.set([]);
    this.loadingDetails.set(true);
    this.showDetailsDialog.set(true);

    this.productionService.getSubmissionDetails(submissionId).subscribe({
      next: (data) => {
        this.selectedDetails.set(data);
        if (data && data.parentValues && data.parentValues.length > 0) {
          const groupsMap = new Map<string, any[]>();
          (data.parentValues || []).forEach((v: any) => {
            const formName = v.formName || 'Inicial';
            if (!groupsMap.has(formName)) {
              groupsMap.set(formName, []);
            }
            groupsMap.get(formName)!.push(v);
          });
          const groups = Array.from(groupsMap.entries()).map(([formName, values]) => ({
            formName,
            values
          }));
          this.detailsParentFormGroups.set(groups);
        } else {
          this.detailsParentFormGroups.set([]);
        }
        this.loadingDetails.set(false);
      },
      error: () => {
        this.loadingDetails.set(false);
        this.showDetailsDialog.set(false);
        this.messageService.add({ severity: 'error', summary: 'Error', detail: 'No se pudieron cargar los detalles de la solicitud.' });
      }
    });
  }

  evaluateFormula(formula: string, values: Record<string, string>, rounding: number = 2): number {
    try {
      if (!formula) return 0;
      let sanitized = formula;
      const keys = Object.keys(values).sort((a, b) => b.length - a.length);
      for (const key of keys) {
        const val = parseFloat(values[key]) || 0;
        sanitized = sanitized.split(key).join(String(val));
      }
      sanitized = sanitized.split('^').join('**');
      let safetyCheck = sanitized;
      const allowedMath = ['Math.abs', 'Math.round', 'Math.ceil', 'Math.floor', 'Math.sqrt', 'Math.pow', 'Math.max', 'Math.min'];
      for (const m of allowedMath) {
        safetyCheck = safetyCheck.split(m).join('');
      }
      safetyCheck = safetyCheck.replace(/[0-9.+\-*/%() \s]/g, '');
      if (safetyCheck.length > 0) {
        console.warn('Unsafe characters detected in evaluated formula:', safetyCheck);
        return 0;
      }
      const result = Function('"use strict"; return (' + sanitized + ')')();
      if (typeof result === 'number' && !isNaN(result) && isFinite(result)) {
        const factor = Math.pow(10, rounding);
        return Math.round(result * factor) / factor;
      }
      return 0;
    } catch (e) {
      console.error('Error evaluating formula:', e);
      return 0;
    }
  }

  recalculateInitialFormulas() {
    const forms = this.initialForms();
    const values = this.initialFormValues();
    let changed = false;
    for (const form of forms) {
      for (const field of form.fields) {
        if (field.type === 'formula') {
          const key = form.id + '_' + field.name;
          const formula = field.metadata?.formula || '';
          const rounding = field.metadata?.formulaRounding ?? 2;
          const labelValues: Record<string, string> = {};
          form.fields.forEach((f: any) => {
            if (f.name !== field.name) {
              labelValues[f.label] = values[form.id + '_' + f.name] || '';
            }
          });
          const result = this.evaluateFormula(formula, labelValues, rounding);
          const resultStr = String(result);
          if (values[key] !== resultStr) {
            values[key] = resultStr;
            changed = true;
          }
        }
      }
    }
    if (changed) {
      this.initialFormValues.set({ ...values });
    }

    const currentTeams = this.teams();
    let teamsChanged = false;
    for (const t of currentTeams) {
      if (t.selected && !this.isTeamEnabled(t)) {
        t.selected = false;
        teamsChanged = true;
      }
    }
    if (teamsChanged) {
      this.teams.set([...currentTeams]);
    }
  }

  recalculateStageFormulas() {
    const fields = this.stageFormFields();
    const values = this.stageFormValues;
    let changed = false;
    for (const field of fields) {
      if (field.type === 'formula') {
        const formula = field.metadata?.formula || '';
        const rounding = field.metadata?.formulaRounding ?? 2;
        const labelValues: Record<string, string> = {};
        fields.forEach((f: any) => {
          if (f.name !== field.name) {
            labelValues[f.label] = values[f.name] || '';
          }
        });
        const result = this.evaluateFormula(formula, labelValues, rounding);
        const resultStr = String(result);
        if (values[field.name] !== resultStr) {
          values[field.name] = resultStr;
          changed = true;
        }
      }
    }
  }

  recalculateParentFormulas() {
    const task = this.selectedTask();
    if (!task || !task.parentForms) return;
    const values = this.stageFormValues;
    for (const form of task.parentForms) {
      for (const field of form.fields) {
        if (field.type === 'formula') {
          const key = form.formId + '_' + field.name;
          const formula = field.metadata?.formula || '';
          const rounding = field.metadata?.formulaRounding ?? 2;
          const labelValues: Record<string, string> = {};
          form.fields.forEach((f: any) => {
            if (f.name !== field.name) {
              labelValues[f.label] = values[form.formId + '_' + f.name] || '';
            }
          });
          const result = this.evaluateFormula(formula, labelValues, rounding);
          values[key] = String(result);
        }
      }
    }
  }

  dynamicListSelected: Record<string, string[]> = {};
  dynamicListRows: Record<string, any[]> = {};
  multiselectSelected: Record<string, string[]> = {};

  initMultiselectField(key: string, rawVal: string) {
    if (rawVal) {
      try {
        const parsed = JSON.parse(rawVal);
        if (Array.isArray(parsed)) {
          this.multiselectSelected[key] = parsed;
          return;
        }
      } catch(e){}
      if (rawVal.trim()) {
        this.multiselectSelected[key] = rawVal.split(',').map(s => s.trim()).filter(Boolean);
        return;
      }
    }
    this.multiselectSelected[key] = [];
  }

  onMultiselectSelectionChange(key: string, selectedOptions: string[], containerType: 'initial' | 'stage') {
    this.multiselectSelected[key] = selectedOptions || [];
    const valStr = JSON.stringify(this.multiselectSelected[key]);
    if (containerType === 'initial') {
      const vals = this.initialFormValues();
      vals[key] = valStr;
      this.initialFormValues.set({ ...vals });
      this.recalculateInitialFormulas();
    } else {
      this.stageFormValues[key] = valStr;
      if (key.includes('_')) {
        this.recalculateParentFormulas();
      } else {
        this.recalculateStageFormulas();
      }
    }
  }

  parseNumericValue(val: any): number {
    if (typeof val === 'number') return isNaN(val) ? NaN : val;
    if (val === undefined || val === null) return NaN;
    let str = String(val).trim().replace(/[^0-9.,-]/g, '');
    if (!str) return NaN;

    if (str.includes('.') && str.includes(',')) {
      const lastDot = str.lastIndexOf('.');
      const lastComma = str.lastIndexOf(',');
      if (lastComma > lastDot) {
        str = str.replace(/\./g, '').replace(',', '.');
      } else {
        str = str.replace(/,/g, '');
      }
    } else if ((str.match(/\./g) || []).length > 1) {
      str = str.replace(/\./g, '');
    } else if ((str.match(/,/g) || []).length > 1) {
      str = str.replace(/,/g, '');
    } else if (str.includes(',')) {
      const parts = str.split(',');
      if (parts[1] && parts[1].length === 3 && parts[0].length <= 3) {
        str = str.replace(',', '');
      } else {
        str = str.replace(',', '.');
      }
    }
    const n = Number(str);
    return isNaN(n) ? NaN : n;
  }

  isFieldVisible(field: any, allFields: any[], formValues: Record<string, any>, formId?: number): boolean {
    if (!field) return false;
    if (field.isActive === false) return false;

    const dependency = field.metadata?.dependency;
    if (!dependency || !dependency.fieldName) {
      return true;
    }

    const parentName = dependency.fieldName;
    const parentKey = formId ? `${formId}_${parentName}` : parentName;
    let parentValue = formValues ? formValues[parentKey] : undefined;
    if (parentValue === undefined && formValues && formId) {
      parentValue = formValues[parentName];
    }
    if (parentValue === undefined && formValues && !formId) {
      const matchKey = Object.keys(formValues).find(k => k === parentName || k.endsWith(`_${parentName}`));
      if (matchKey) {
        parentValue = formValues[matchKey];
      }
    }

    let op = dependency.operator;
    const requiredVal = dependency.value;

    if (!op) {
      if (typeof requiredVal === 'string') {
        const trimmed = requiredVal.trim();
        if (trimmed.startsWith('>=')) op = 'gte';
        else if (trimmed.startsWith('>')) op = 'gt';
        else if (trimmed.startsWith('<=')) op = 'lte';
        else if (trimmed.startsWith('<')) op = 'lt';
        else if (trimmed.startsWith('!=')) op = 'neq';
        else op = 'eq';
      } else {
        op = 'eq';
      }
    }

    if (op === 'is_empty') {
      return parentValue === undefined || parentValue === null || String(parentValue).trim() === '' || String(parentValue) === '[]';
    }

    if (op === 'is_not_empty') {
      return parentValue !== undefined && parentValue !== null && String(parentValue).trim() !== '' && String(parentValue) !== '[]';
    }

    if (parentValue === undefined || parentValue === null || String(parentValue).trim() === '') {
      return false;
    }

    if (['gt', 'gte', 'lt', 'lte'].includes(op)) {
      const numParent = this.parseNumericValue(parentValue);
      const numTarget = this.parseNumericValue(requiredVal);
      if (isNaN(numParent) || isNaN(numTarget)) {
        return false;
      }
      if (op === 'gt') return numParent > numTarget;
      if (op === 'gte') return numParent >= numTarget;
      if (op === 'lt') return numParent < numTarget;
      if (op === 'lte') return numParent <= numTarget;
    }

    const parentField = allFields ? allFields.find(f => f.name === parentName) : null;

    if (parentField && (parentField.type === 'multiselect' || parentField.type === 'dynamic_list')) {
      let selectedList: string[] = [];
      try {
        const parsed = typeof parentValue === 'string' ? JSON.parse(parentValue) : parentValue;
        if (Array.isArray(parsed)) {
          selectedList = parsed.map(i => typeof i === 'object' && i !== null ? (i.item || i.product || i.name || i.value || JSON.stringify(i)) : String(i)).filter(Boolean);
        } else {
          selectedList = [String(parentValue)];
        }
      } catch(e) {
        selectedList = String(parentValue).split(',').map(s => s.trim()).filter(Boolean);
      }

      const cleanReqList = Array.isArray(requiredVal) 
        ? requiredVal.map(v => String(v).trim()).filter(v => v && v !== 'null' && v !== '_null')
        : (requiredVal !== undefined && requiredVal !== null ? [String(requiredVal).trim()] : []);

      if (op === 'neq') {
        return !cleanReqList.some(val => selectedList.includes(val));
      }
      return cleanReqList.some(val => selectedList.includes(val));
    }

    const parentStr = String(parentValue).trim().toLowerCase();

    if (Array.isArray(requiredVal)) {
      const cleanReq = requiredVal
        .map(v => String(v).trim().toLowerCase())
        .filter(v => v && v !== 'null' && v !== '_null');
      if (op === 'neq') {
        return !cleanReq.includes(parentStr);
      }
      if (op === 'contains') {
        return cleanReq.some(val => parentStr.includes(val));
      }
      return cleanReq.includes(parentStr);
    }

    const targetStr = String(requiredVal ?? '').trim().toLowerCase();
    if (op === 'neq') {
      return parentStr !== targetStr;
    }
    if (op === 'contains') {
      return parentStr.includes(targetStr);
    }
    return parentStr === targetStr;
  }

  initDynamicListField(key: string, rawVal: string) {
    if (!this.dynamicListRows[key]) {
      this.dynamicListRows[key] = [];
    }
    if (rawVal) {
      try {
        const parsed = JSON.parse(rawVal);
        if (Array.isArray(parsed)) {
          this.dynamicListRows[key] = parsed;
          this.dynamicListSelected[key] = parsed.map(i => i.item || i.product).filter(Boolean);
          return;
        }
      } catch(e){}
    }
    this.dynamicListRows[key] = [];
    this.dynamicListSelected[key] = [];
  }

  onDynamicListSelectionChange(key: string, selectedOptions: string[], field: any, containerType: 'initial' | 'stage') {
    this.dynamicListSelected[key] = selectedOptions || [];
    if (!this.dynamicListRows[key]) {
      this.dynamicListRows[key] = [];
    }
    const currentList = this.dynamicListRows[key];
    const subFields = field?.metadata?.subFields && field.metadata.subFields.length > 0
      ? field.metadata.subFields
      : [{ name: 'quantity', label: 'Cantidad', type: 'number' }];

    const newList = (selectedOptions || []).map(opt => {
      const existing = currentList.find(i => (i.item || i.product) === opt);
      if (existing) return existing;
      const itemObj: Record<string, any> = { item: opt };
      subFields.forEach((sf: any) => {
        itemObj[sf.name] = (sf.type === 'number' || sf.type === 'decimal') ? 1 : '';
      });
      return itemObj;
    });

    this.dynamicListRows[key] = newList;

    const jsonVal = JSON.stringify(newList);
    if (containerType === 'initial') {
      const vals = this.initialFormValues();
      vals[key] = jsonVal;
      this.initialFormValues.set({ ...vals });
      this.recalculateInitialFormulas();
    } else {
      this.stageFormValues[key] = jsonVal;
      this.recalculateStageFormulas();
    }
  }

  updateDynamicListItemValue(key: string, itemIdx: number, subFieldName: string, newVal: any, containerType: 'initial' | 'stage') {
    const list = this.dynamicListRows[key] || [];
    if (list[itemIdx]) {
      list[itemIdx][subFieldName] = newVal;
      const jsonVal = JSON.stringify(list);
      if (containerType === 'initial') {
        const vals = this.initialFormValues();
        vals[key] = jsonVal;
        this.initialFormValues.set({ ...vals });
        this.recalculateInitialFormulas();
      } else {
        this.stageFormValues[key] = jsonVal;
        this.recalculateStageFormulas();
      }
    }
  }

  removeDynamicListItem(key: string, itemIdx: number, containerType: 'initial' | 'stage') {
    const list = this.dynamicListRows[key] || [];
    const removedItem = list[itemIdx];
    list.splice(itemIdx, 1);

    if (removedItem) {
      const name = removedItem.item || removedItem.product;
      this.dynamicListSelected[key] = (this.dynamicListSelected[key] || []).filter(i => i !== name);
    }

    const jsonVal = JSON.stringify(list);
    if (containerType === 'initial') {
      const vals = this.initialFormValues();
      vals[key] = jsonVal;
      this.initialFormValues.set({ ...vals });
      this.recalculateInitialFormulas();
    } else {
      this.stageFormValues[key] = jsonVal;
      this.recalculateStageFormulas();
    }
  }

  isDynamicListValue(val: any): boolean {
    if (typeof val !== 'string' || !val.trim().startsWith('[')) return false;
    try {
      const parsed = this.parseDynamicList(val);
      return parsed.length > 0 && typeof parsed[0] === 'object' && parsed[0] !== null && ('item' in parsed[0] || 'product' in parsed[0]);
    } catch {
      return false;
    }
  }

  /**
   * Evaluates if a dynamic_list field should span full width (both columns, col-12)
   * in read-only / historical views.
   * Rule: Full width (2 columns) if:
   *   1. It has more than 2 numeric fields (> 2)
   *   2. OR it has at least 1 string/text field (>= 1)
   */
  shouldDynamicListSpanFullWidth(val: any): boolean {
    if (!val || !this.isDynamicListValue(val.value)) return false;

    // Check metadata subFields first if available
    let metadata = val.metadata || val.field?.metadata;
    if (typeof metadata === 'string') {
      try { metadata = JSON.parse(metadata); } catch {}
    }
    const subFields: any[] = metadata?.subFields;

    if (Array.isArray(subFields) && subFields.length > 0) {
      let numericCount = 0;
      let hasStringField = false;

      for (const sf of subFields) {
        const type = (sf.type || '').toLowerCase().trim();
        if (type === 'number' || type === 'decimal') {
          numericCount++;
        } else {
          hasStringField = true;
        }
      }

      if (hasStringField || numericCount > 2) {
        return true;
      }
      return false;
    }

    // Fallback: analyze data rows directly
    const rows = this.parseDynamicList(val.value);
    if (!rows || rows.length === 0) return false;

    const firstRow = rows[0];
    const keys = this.getDynamicListKeys(firstRow);

    let numericCount = 0;
    let hasStringField = false;

    for (const k of keys) {
      let isNumeric = true;
      let hasValue = false;

      for (const r of rows) {
        const cell = r[k];
        if (cell !== null && cell !== undefined && cell !== '') {
          hasValue = true;
          if (typeof cell === 'number') {
            // numeric
          } else if (typeof cell === 'string') {
            const trimmed = cell.trim();
            const num = Number(trimmed.replace(',', '.'));
            if (trimmed === '' || isNaN(num)) {
              isNumeric = false;
              break;
            }
          } else {
            isNumeric = false;
            break;
          }
        }
      }

      if (hasValue && !isNumeric) {
        hasStringField = true;
      } else {
        numericCount++;
      }
    }

    return hasStringField || numericCount > 2;
  }

  /**
   * Checks whether a specific column in dynamic_list is numeric
   * to align it centered (numbers) or left-aligned with proper width (text).
   */
  isDynamicListColNumeric(col: string, val: any): boolean {
    if (!col || !val) return true;

    let metadata = val.metadata || val.field?.metadata;
    if (typeof metadata === 'string') {
      try { metadata = JSON.parse(metadata); } catch {}
    }
    const subFields: any[] = metadata?.subFields;

    if (Array.isArray(subFields) && subFields.length > 0) {
      const sf = subFields.find(f => (f.name || '').toLowerCase() === col.toLowerCase() || (f.label || '').toLowerCase() === col.toLowerCase());
      if (sf) {
        const type = (sf.type || '').toLowerCase().trim();
        return type === 'number' || type === 'decimal';
      }
    }

    const rows = this.parseDynamicList(val.value);
    if (!rows || rows.length === 0) return true;

    for (const r of rows) {
      const cell = r[col];
      if (cell !== null && cell !== undefined && cell !== '') {
        if (typeof cell === 'number') return true;
        const trimmed = String(cell).trim();
        const num = Number(trimmed.replace(',', '.'));
        if (trimmed !== '' && !isNaN(num)) return true;
        return false;
      }
    }

    return true;
  }

  /**
   * Dynamically calculates modal width based on whether the submission contains
   * wide tables/dynamic lists and how many columns they have.
   */
  getDynamicDialogWidth(target?: any, parentGroups?: any[]): string {
    let maxCols = 0;
    const checkVal = (v: any) => {
      const valStr = typeof v === 'object' && v !== null ? v.value : v;
      if (this.isDynamicListValue(valStr)) {
        const rows = this.parseDynamicList(valStr);
        if (rows && rows.length > 0) {
          const keys = this.getDynamicListKeys(rows[0]);
          if (keys.length > maxCols) {
            maxCols = keys.length;
          }
        }
      }
    };

    if (target?.values && Array.isArray(target.values)) {
      target.values.forEach(checkVal);
    }
    if (parentGroups && Array.isArray(parentGroups)) {
      parentGroups.forEach(g => {
        if (g?.values && Array.isArray(g.values)) {
          g.values.forEach(checkVal);
        }
      });
    }
    if (target?.parentValues && Array.isArray(target.parentValues)) {
      target.parentValues.forEach(checkVal);
    }
    if (target?.historyStages && Array.isArray(target.historyStages)) {
      target.historyStages.forEach((s: any) => {
        if (s?.values && Array.isArray(s.values)) {
          s.values.forEach(checkVal);
        }
      });
    }
    if (this.dynamicListRows) {
      Object.values(this.dynamicListRows).forEach((rows: any) => {
        if (Array.isArray(rows) && rows.length > 0) {
          const keys = Object.keys(rows[0]).filter(k => k !== 'item' && k !== 'product');
          if (keys.length > maxCols) {
            maxCols = keys.length;
          }
        }
      });
    }

    if (maxCols >= 7) return '1150px';
    if (maxCols >= 4) return '920px';
    if (maxCols >= 2) return '820px';
    return '780px';
  }

  private parsedListCache = new Map<string, any[]>();
  parseDynamicList(val: any): any[] {
    if (!val || typeof val !== 'string') return [];
    if (this.parsedListCache.has(val)) {
      return this.parsedListCache.get(val)!;
    }
    try {
      const parsed = JSON.parse(val);
      if (Array.isArray(parsed)) {
        this.parsedListCache.set(val, parsed);
        return parsed;
      }
    } catch {}
    return [];
  }

  getDynamicListKeys(item: any): string[] {
    if (!item || typeof item !== 'object') return [];
    return Object.keys(item).filter(k => k !== 'item' && k !== 'product');
  }

  formatLabel(key: string): string {
    if (!key) return '';
    const lower = key.toLowerCase().trim();
    const dictionary: Record<string, string> = {
      quantity: 'Cantidad',
      cant: 'Cantidad',
      cantidad: 'Cantidad',
      product: 'Producto',
      producto: 'Producto',
      item: 'Ítem',
      items: 'Ítems',
      price: 'Precio',
      cost: 'Costo',
      total: 'Total',
      value: 'Valor',
      valor: 'Valor',
      name: 'Nombre',
      description: 'Descripción',
      observation: 'Observación',
      observations: 'Observaciones',
      comments: 'Comentarios',
      comment: 'Comentario',
      date: 'Fecha',
      status: 'Estado',
      type: 'Tipo',
      unit: 'Unidad',
      format: 'Formato',
      channel: 'Canal',
      platform: 'Plataforma',
      notes: 'Notas',
      file: 'Archivo',
      files: 'Archivos'
    };
    if (dictionary[lower]) {
      return dictionary[lower];
    }
    return key.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  }

  isAreaEnabled(item: any): boolean {
    return this.isTeamEnabled(item);
  }

  hasTeamMembers(team: any): boolean {
    if (!team) return false;
    if (team.leaderId || team.leader) return true;
    if (Array.isArray(team.users) && team.users.length > 0) return true;
    return false;
  }

  cycleTeamAssignmentMode(team: any, event?: Event) {
    if (event) {
      event.stopPropagation();
    }
    const currentMode = team.assignmentMode || 'leader';
    let nextMode: 'leader' | 'random' | 'workflow' = 'leader';
    if (currentMode === 'leader') {
      nextMode = 'random';
    } else if (currentMode === 'random') {
      nextMode = 'workflow';
    } else {
      nextMode = 'leader';
    }
    team.assignmentMode = nextMode;
    if (nextMode !== 'random') {
      team.selectedSubteamId = 0;
    }
  }

  getSubteamOptionsForTeam(team: any): { label: string; value: number; memberCount: number; isMain: boolean }[] {
    const mainCount = Array.isArray(team?.users) ? team.users.length : 0;
    const options: Array<{ label: string; value: number; memberCount: number; isMain: boolean }> = [
      {
        label: `Equipo Principal (${mainCount} ${mainCount === 1 ? 'miembro' : 'miembros'})`,
        value: 0,
        memberCount: mainCount,
        isMain: true
      }
    ];

    if (team && Array.isArray(team.subteams)) {
      for (const s of team.subteams) {
        if (s.isActive !== false) {
          const count = Array.isArray(s.subteamUsers) ? s.subteamUsers.length : 0;
          options.push({
            label: `Subequipo: ${s.name} (${count} ${count === 1 ? 'miembro' : 'miembros'})`,
            value: s.id,
            memberCount: count,
            isMain: false
          });
        }
      }
    }

    return options;
  }

  getTeamAssignmentBadge(team: any): { label: string; icon: string; severity: 'info' | 'success' | 'warn' | 'danger' | 'secondary' | 'contrast'; tooltip: string; bgClass: string; textClass: string; borderClass: string } {
    const mode = team.assignmentMode || 'leader';

    if (mode === 'workflow') {
      return {
        label: 'Según Flujo (Etapa 1)',
        icon: 'git-branch',
        severity: 'warn',
        tooltip: 'Asignación según Flujo: La etapa 1 se asignará según la regla configurada en la Etapa 1 del Flujo de Trabajo. Haz clic para alternar modo.',
        bgClass: 'bg-orange-50',
        textClass: 'text-orange-800',
        borderClass: 'border-orange-200'
      };
    }

    if (mode === 'leader') {
      if (team.leader) {
        return {
          label: `Líder: ${team.leader.name}`,
          icon: 'user-check',
          severity: 'info',
          tooltip: `Asignar a Líder: La etapa 1 se asignará a ${team.leader.name}. Haz clic para alternar modo.`,
          bgClass: 'bg-blue-50',
          textClass: 'text-blue-700',
          borderClass: 'border-blue-200'
        };
      } else {
        return {
          label: 'Líder (Sin asignar)',
          icon: 'user-check',
          severity: 'warn',
          tooltip: 'Asignar a Líder: Este equipo no tiene líder asignado. Haz clic para alternar modo.',
          bgClass: 'bg-amber-50',
          textClass: 'text-amber-800',
          borderClass: 'border-amber-200'
        };
      }
    }

    // Modo 'random'
    if (team.selectedSubteamId && team.selectedSubteamId > 0 && Array.isArray(team.subteams)) {
      const sub = team.subteams.find((s: any) => s.id === team.selectedSubteamId);
      if (sub) {
        const count = Array.isArray(sub.subteamUsers) ? sub.subteamUsers.length : 0;
        return {
          label: `Azar en Subequipo: ${sub.name} (${count})`,
          icon: 'shuffle',
          severity: 'success',
          tooltip: `Asignación Aleatoria al Subequipo: La etapa 1 se asignará al azar entre los ${count} miembros de "${sub.name}". Haz clic para alternar modo.`,
          bgClass: 'bg-purple-50',
          textClass: 'text-purple-700',
          borderClass: 'border-purple-200'
        };
      }
    }

    const mainCount = Array.isArray(team.users) ? team.users.length : 0;
    return {
      label: `Azar en Equipo Principal (${mainCount})`,
      icon: 'shuffle',
      severity: 'success',
      tooltip: `Asignación Aleatoria: La etapa 1 se asignará al azar entre los ${mainCount} miembros del equipo principal. Haz clic para alternar modo.`,
      bgClass: 'bg-purple-50',
      textClass: 'text-purple-700',
      borderClass: 'border-purple-200'
    };
  }

  getTeamDisabledReason(team: any): string | undefined {
    if (!this.isTeamConditionMet(team)) {
      return 'No cumple con las condiciones configuradas para este formulario inicial.';
    }
    return undefined;
  }

  onInitialFormChange() {
    this.recalculateInitialFormulas();
  }

  isTeamEnabled(team: any): boolean {
    return this.isTeamConditionMet(team);
  }

  isTeamConditionMet(item: any): boolean {
    if (!item) return false;
    let meta = item.metadata;
    if (meta && typeof meta === 'string') {
      try { meta = JSON.parse(meta); } catch(e) {}
    }
    if (!meta || !meta.enableConditions || !Array.isArray(meta.enableConditions) || meta.enableConditions.length === 0) {
      return true;
    }

    const currentFormId = this.selectedInitialFormId();
    if (!currentFormId) {
      return true;
    }

    const currentForm = this.selectedInitialForm();
    const currentFormFields = currentForm?.fields || [];
    const currentFormFieldNames = new Set<string>(currentFormFields.map((f: any) => f.name));

    // Filtrar únicamente las condiciones que pertenecen al formulario inicial que se está llenando
    const applicableConditions = meta.enableConditions.filter((cond: any) => {
      if (!cond) return false;

      const keys: string[] = cond.fieldKeys && Array.isArray(cond.fieldKeys) && cond.fieldKeys.length > 0
        ? cond.fieldKeys
        : (cond.fieldKey ? [cond.fieldKey] : []);

      // 1. Detección por prefijo numérico en fieldKey (ej: "42_campo_...").
      // Este prefijo es la fuente de verdad definitiva sobre a qué formulario pertenece el campo configurado.
      let condFormId: number | null = null;
      for (const key of keys) {
        if (typeof key === 'string') {
          const match = key.match(/^(\d+)_(.+)$/);
          if (match) {
            condFormId = Number(match[1]);
            break;
          }
        }
      }

      // 2. Si no tenía prefijo numérico en la key, verificar por formId explícito
      if (condFormId === null && cond.formId !== undefined && cond.formId !== null && cond.formId !== '') {
        condFormId = Number(cond.formId);
      }

      // Si se determinó un formId (por prefijo o explícito), comparar estrictamente con el formulario activo
      if (condFormId !== null) {
        return Number(condFormId) === Number(currentFormId);
      }

      // 3. Fallback: verificar si el nombre del campo sin prefijo existe en el formulario actual
      for (const key of keys) {
        if (typeof key === 'string') {
          const cleanKey = key.includes('_') ? key.split('_').slice(1).join('_') : key;
          if (currentFormFieldNames.has(key) || currentFormFieldNames.has(cleanKey)) {
            return true;
          }
        }
      }

      return false;
    });

    // Si el formulario actual no tiene filtros configurados para este equipo, no se restringe
    if (applicableConditions.length === 0) {
      return true;
    }

    const values = this.initialFormValues();
    const removeAccents = (str: string) => str.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

    for (const cond of applicableConditions) {
      let val: any = undefined;
      const keys = cond.fieldKeys || (cond.fieldKey ? [cond.fieldKey] : []);
      for (const key of keys) {
        if (values[key] !== undefined && values[key] !== null && values[key] !== '') {
          val = values[key];
          break;
        }

        const formId = this.selectedInitialFormId();
        if (formId && values[`${formId}_${key}`] !== undefined && values[`${formId}_${key}`] !== null && values[`${formId}_${key}`] !== '') {
          val = values[`${formId}_${key}`];
          break;
        }

        const cleanKey = key.includes('_') ? key.split('_').slice(1).join('_') : key;
        if (formId && values[`${formId}_${cleanKey}`] !== undefined && values[`${formId}_${cleanKey}`] !== null && values[`${formId}_${cleanKey}`] !== '') {
          val = values[`${formId}_${cleanKey}`];
          break;
        }
      }

      const op = cond.operator || 'contains';
      const condVal = cond.value;

      if (op === 'is_empty') {
        if (val !== undefined && val !== null && String(val).trim() !== '' && String(val) !== '[]') {
          return false;
        }
        continue;
      }

      if (op === 'is_not_empty') {
        if (val === undefined || val === null || String(val).trim() === '' || String(val) === '[]') {
          return false;
        }
        continue;
      }

      if (val === undefined || val === null || val === '') {
        return false;
      }

      let condValuesArray: string[] = [];
      if (Array.isArray(condVal)) {
        condValuesArray = condVal.map(v => removeAccents(String(v)).toLowerCase().trim());
      } else if (typeof condVal === 'string' && condVal.startsWith('[') && condVal.endsWith(']')) {
        try {
          const parsed = JSON.parse(condVal);
          condValuesArray = Array.isArray(parsed) ? parsed.map(v => removeAccents(String(v)).toLowerCase().trim()) : [removeAccents(String(condVal)).toLowerCase().trim()];
        } catch(e) {
          condValuesArray = [removeAccents(String(condVal)).toLowerCase().trim()];
        }
      } else if (condVal !== undefined && condVal !== null) {
        condValuesArray = [removeAccents(String(condVal)).toLowerCase().trim()];
      }

      let userValuesArray: string[] = [];
      if (Array.isArray(val)) {
        userValuesArray = val.map(v => typeof v === 'object' && v !== null ? (v.item || v.product || v.name || JSON.stringify(v)) : String(v));
      } else if (typeof val === 'string' && val.startsWith('[') && val.endsWith(']')) {
        try {
          const parsed = JSON.parse(val);
          if (Array.isArray(parsed)) {
            userValuesArray = parsed.map(v => typeof v === 'object' && v !== null ? (v.item || v.product || v.name || JSON.stringify(v)) : String(v));
          } else {
            userValuesArray = [val];
          }
        } catch(e) {
          userValuesArray = [val];
        }
      } else {
        userValuesArray = [String(val)];
      }
      userValuesArray = userValuesArray.map(v => removeAccents(String(v)).toLowerCase().trim());

      if (op === 'contains') {
        const matches = condValuesArray.some(cv => userValuesArray.some(uv => uv.includes(cv)));
        if (!matches) {
          return false;
        }
      } else if (op === 'eq') {
        const matches = condValuesArray.some(cv => userValuesArray.includes(cv));
        if (!matches) {
          return false;
        }
      } else if (op === 'neq') {
        const matches = condValuesArray.some(cv => userValuesArray.includes(cv));
        if (matches) {
          return false;
        }
      } else if (op === 'gt') {
        const numVal = this.parseNumericValue(val);
        const numCond = this.parseNumericValue(condVal);
        if (isNaN(numVal) || isNaN(numCond) || numVal <= numCond) {
          return false;
        }
      } else if (op === 'lt') {
        const numVal = this.parseNumericValue(val);
        const numCond = this.parseNumericValue(condVal);
        if (isNaN(numVal) || isNaN(numCond) || numVal >= numCond) {
          return false;
        }
      } else if (op === 'gte') {
        const numVal = this.parseNumericValue(val);
        const numCond = this.parseNumericValue(condVal);
        if (isNaN(numVal) || isNaN(numCond) || numVal < numCond) {
          return false;
        }
      } else if (op === 'lte') {
        const numVal = this.parseNumericValue(val);
        const numCond = this.parseNumericValue(condVal);
        if (isNaN(numVal) || isNaN(numCond) || numVal > numCond) {
          return false;
        }
      }
    }

    return true;
  }

  getDisplayInitialValues(item: any): any[] {
    if (!item) return [];
    if (item.parentValues && item.parentValues.length > 0) {
      return item.parentValues;
    }
    return item.values || [];
  }
}
