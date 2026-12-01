import { BaseApiService } from './base-api.service';
import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { ProductionRequest } from '../models/common/production-request';
import { Objective } from '../models/common/objective';
import { Gender } from '../models/common/gender';
import { AgeRange } from '../models/common/age-range';
import { SocioeconomicLevel } from '../models/common/socioeconomic-level';
import { FormatType } from '../models/common/format-type';
import { RightsDuration } from '../models/common/rights-duration';
import { Product } from '../models/common/product';
import { ProductionRequestHistory } from '../models/common/production-request-history';
import { Status } from '../models/common/status';

@Injectable({
  providedIn: 'root'
})
export class ProductionService extends BaseApiService {
  private apiUrl = `${environment.apiUrl}/production`;
  private objectiveUrl = `${environment.apiUrl}/objectives`;
  private audienceUrl = `${environment.apiUrl}/audience`;
  private statusUrl = `${environment.apiUrl}/statuses`;

  getProductionRequests(): Observable<ProductionRequest[]> {
    return this.http.get<ProductionRequest[]>(this.apiUrl);
  }

  getProductionRequest(id: number): Observable<ProductionRequest> {
    return this.http.get<ProductionRequest>(`${this.apiUrl}/${id}`);
  }

  getProductionRequestById(id: number): Observable<ProductionRequest> {
    return this.getProductionRequest(id);
  }

  createProductionRequest(request: Partial<ProductionRequest>): Observable<ProductionRequest> {
    return this.http.post<ProductionRequest>(this.apiUrl, request);
  }

  updateProductionRequest(id: number, request: Partial<ProductionRequest>): Observable<ProductionRequest> {
    return this.http.put<ProductionRequest>(`${this.apiUrl}/${id}`, request);
  }

  updateStepGeneral(id: number, request: Partial<ProductionRequest>): Observable<ProductionRequest> {
    return this.http.put<ProductionRequest>(`${this.apiUrl}/${id}/general`, request);
  }

  updateStepCustomer(id: number, data: any): Observable<ProductionRequest> {
    return this.http.put<ProductionRequest>(`${this.apiUrl}/${id}/customer`, { customerData: data });
  }

  updateStepCampaign(id: number, data: any, status?: string, deliveryDate?: string): Observable<ProductionRequest> {
    return this.http.put<ProductionRequest>(`${this.apiUrl}/${id}/campaign`, { campaignDetail: data, status, deliveryDate });
  }

  updateStepAudience(id: number, data: any): Observable<ProductionRequest> {
    return this.http.put<ProductionRequest>(`${this.apiUrl}/${id}/audience`, { audienceData: data });
  }

  updateStepProduction(id: number, data: any): Observable<ProductionRequest> {
    return this.http.put<ProductionRequest>(`${this.apiUrl}/${id}/production`, { productionInfo: data });
  }

  deleteProductionRequest(id: number): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/${id}`);
  }

  getHistory(id: number): Observable<ProductionRequestHistory[]> {
    return this.http.get<ProductionRequestHistory[]>(`${this.apiUrl}/${id}/history`);
  }

  moveRequest(id: number, stage: string, data?: any): Observable<ProductionRequest> {
    return this.http.put<ProductionRequest>(`${this.apiUrl}/${id}/move`, { stage, ...data });
  }

  saveMaterialData(id: number, data: any): Observable<ProductionRequest> {
    return this.http.put<ProductionRequest>(`${this.apiUrl}/${id}/material-data`, { materialData: data });
  }

  addMaterialRegister(id: number, register: { category: string, type: string, solution: string, jsonRequest: any }): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/${id}/material`, register);
  }

  getMaterialRegisters(id: number): Observable<any[]> {
    return this.http.get<any[]>(`${this.apiUrl}/${id}/material`);
  }

  getProducts(): Observable<Product[]> {
    return this.http.get<Product[]>(`${this.apiUrl}/products`);
  }

  getObjectives(): Observable<Objective[]> {
    return this.http.get<Objective[]>(this.objectiveUrl);
  }

  getGenders(): Observable<Gender[]> {
    return this.http.get<Gender[]>(`${this.audienceUrl}/genders`);
  }

  getAgeRanges(): Observable<AgeRange[]> {
    return this.http.get<AgeRange[]>(`${this.audienceUrl}/age-ranges`);
  }

  getSocioeconomicLevels(): Observable<SocioeconomicLevel[]> {
    return this.http.get<SocioeconomicLevel[]>(`${this.audienceUrl}/socioeconomic-levels`);
  }

  getFormatTypes(): Observable<FormatType[]> {
    return this.http.get<FormatType[]>(`${this.apiUrl}/format-types`);
  }

  getRightsDurations(): Observable<RightsDuration[]> {
    return this.http.get<RightsDuration[]>(`${this.apiUrl}/rights-durations`);
  }

  getWorkflowStages(): Observable<{ id: string; label: string }[]> {
    return this.http.get<{ id: string; label: string }[]>(`${this.apiUrl}/workflow-stages`);
  }

  getRequestTypes(): Observable<any[]> {
    return this.http.get<any[]>(`${this.apiUrl}/request-types`);
  }

  getInitialForm(): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/initial-form`);
  }

  getStatuses(): Observable<Status[]> {
    return this.http.get<Status[]>(this.statusUrl);
  }

  getDynamicFormFields(formId: number, includeInactive: boolean = false): Observable<any[]> {
    return this.http.get<any[]>(`${this.apiUrl}/forms/${formId}/fields`, {
      params: { includeInactive: String(includeInactive) }
    });
  }

  submitDynamicForm(
    formId: number,
    values: any,
    targetFormIds?: number[],
    submissions?: any[],
    targetTeamIds?: number[],
    targetTeams?: Array<{ teamId: number; subteamId?: number | null; assignmentMode?: string }>,
    closingConfig?: { formId?: number | null; workflowId?: number | null }
  ): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/submissions`, {
      formId,
      values,
      targetFormIds,
      submissions,
      targetTeamIds,
      targetTeams,
      closingConfig
    });
  }

  getDynamicSubmissions(params?: any): Observable<any> {
    let httpParams = new HttpParams();
    if (params) {
      Object.keys(params).forEach(key => {
        if (params[key] !== undefined && params[key] !== null && params[key] !== '') {
          if (Array.isArray(params[key])) {
            if (params[key].length > 0) {
              httpParams = httpParams.set(key, params[key].join(','));
            }
          } else {
            httpParams = httpParams.set(key, String(params[key]));
          }
        }
      });
    }
    return this.http.get<any>(`${this.apiUrl}/submissions`, { params: httpParams });
  }

  adminGetForms(): Observable<any[]> {
    return this.http.get<any[]>(`${this.apiUrl}/admin/forms`);
  }

  adminCreateForm(data: any): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/admin/forms`, data);
  }

  adminUpdateForm(id: number, data: any): Observable<any> {
    return this.http.put<any>(`${this.apiUrl}/admin/forms/${id}`, data);
  }

  adminDeleteForm(id: number, physicalDelete: boolean = false): Observable<any> {
    return this.http.delete<any>(`${this.apiUrl}/admin/forms/${id}`, {
      params: { physicalDelete: String(physicalDelete) }
    });
  }

  adminSaveFields(formId: number, fields: any[]): Observable<any[]> {
    return this.http.post<any[]>(`${this.apiUrl}/admin/forms/${formId}/fields`, fields);
  }

  adminGetStages(formId: number): Observable<any[]> {
    return this.http.get<any[]>(`${this.apiUrl}/admin/forms/${formId}/stages`);
  }

  adminSaveStages(formId: number, stages: any[]): Observable<any[]> {
    return this.http.post<any[]>(`${this.apiUrl}/admin/forms/${formId}/stages`, stages);
  }

  adminGetWorkflows(): Observable<any[]> {
    return this.http.get<any[]>(`${this.apiUrl}/admin/workflows`);
  }

  adminCreateWorkflow(data: any): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/admin/workflows`, data);
  }

  adminUpdateWorkflow(id: number, data: any): Observable<any> {
    return this.http.put<any>(`${this.apiUrl}/admin/workflows/${id}`, data);
  }

  adminDeleteWorkflow(id: number): Observable<any> {
    return this.http.delete<any>(`${this.apiUrl}/admin/workflows/${id}`);
  }

  adminGetWorkflowStages(workflowId: number): Observable<any[]> {
    return this.http.get<any[]>(`${this.apiUrl}/admin/workflows/${workflowId}/stages`);
  }

  adminSaveWorkflowStages(workflowId: number, stages: any[]): Observable<any[]> {
    return this.http.post<any[]>(`${this.apiUrl}/admin/workflows/${workflowId}/stages`, stages);
  }

  getSubmissionDetails(submissionId: number): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/submissions/${submissionId}`);
  }

  getPendingApprovals(params?: any): Observable<any> {
    let httpParams = new HttpParams();
    if (params) {
      Object.keys(params).forEach(key => {
        if (params[key] !== undefined && params[key] !== null && params[key] !== '') {
          if (Array.isArray(params[key])) {
            if (params[key].length > 0) {
              httpParams = httpParams.set(key, params[key].join(','));
            }
          } else {
            httpParams = httpParams.set(key, String(params[key]));
          }
        }
      });
    }
    return this.http.get<any>(`${this.apiUrl}/approvals/pending`, { params: httpParams });
  }

  actionApproval(stateId: number, action: 'approve' | 'reject', notes: string, formValues?: any, consecutive?: string, chosenNextAssignee?: any, attachments?: { name: string; url: string }[]): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/approvals/${stateId}/action`, { action, notes, formValues, consecutive, chosenNextAssignee, attachments });
  }

  setStagePriority(stateId: number, priority: 'Alta' | 'Media' | 'Baja' | null): Observable<any> {
    return this.http.put<any>(`${this.apiUrl}/approvals/${stateId}/priority`, { priority });
  }

  setStageCustomStatus(stateId: number, customStatus: string | null): Observable<any> {
    return this.http.put<any>(`${this.apiUrl}/approvals/${stateId}/custom-status`, { customStatus });
  }

  addApprovalComment(stateId: number, comment: string, attachments?: { name: string; url: string }[]): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/approvals/${stateId}/comment`, { comment, attachments });
  }

  deleteSubmission(submissionId: number, reason: string): Observable<any> {
    return this.http.delete<any>(`${this.apiUrl}/submissions/${submissionId}`, { body: { reason } });
  }

  cancelSubmission(submissionId: number, reason: string): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/submissions/${submissionId}/cancel`, { reason });
  }

  returnSubmissionToStage(submissionId: number, targetStageId: number, notes: string, targetSubmissionId?: number, attachments?: { name: string; url: string }[]): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/submissions/${submissionId}/return-stage`, {
      targetStageId,
      notes,
      targetSubmissionId,
      attachments
    });
  }

  reassignSubmissionUser(
    submissionId: number,
    payload: { targetType: 'requester' | 'assignee'; newUserId: number; reason: string; stateId?: number }
  ): Observable<any> {
    return this.http.put<any>(`${this.apiUrl}/submissions/${submissionId}/reassign`, payload);
  }
}
