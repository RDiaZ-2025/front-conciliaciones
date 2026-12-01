import { ProductionRequest, Product, User, FormatType, RightsDuration, Team, Subteam, SubteamUser, ProductionRequestType, DynamicWorkflow, DynamicForm, DynamicFormField, DynamicFormSubmission, DynamicFormFieldValue, DynamicWorkflowStage, DynamicSubmissionWorkflowState, DynamicSubmissionComment, DynamicStageUserPriority, StagePriorityLevel } from "../models";
import { AppDataSource } from "../config/typeorm.config";
import { NotificationService } from './notification.service';
import { ProductionRequestHistoryService } from './production_request_history.service';
import { AuthService } from './auth.service';
import { WorkflowService } from './workflow.service';
import { Not, In, IsNull } from "typeorm";
import { WORKFLOW_STAGES } from "../constants/workflow";
import { ProductionRequestDTO } from '../types';
import { CustomerData } from '../models/CustomerData';
import { AudienceData } from '../models/AudienceData';
import { CampaignDetail } from '../models/CampaignDetail';
import { ProductionInfo } from '../models/ProductionInfo';
import { DeepPartial } from 'typeorm';
import { productionAssignmentService } from './production_assignment.service';
import { dynamicFormService } from './dynamic_form.service';

const authService = new AuthService();
const workflowService = new WorkflowService();
const notificationService = new NotificationService();
const historyService = new ProductionRequestHistoryService();

const performSmartAssignment = (department: string) => productionAssignmentService.performSmartAssignment(department);

export class ProductionService {
    async getFormatTypes() {
        if (!AppDataSource.isInitialized) throw new Error('Base de datos no disponible');
        return await AppDataSource.getRepository(FormatType).find();
    }

    async getRightsDurations() {
        if (!AppDataSource.isInitialized) throw new Error('Base de datos no disponible');
        return await AppDataSource.getRepository(RightsDuration).find();
    }

    async getWorkflowStages() {
        return WORKFLOW_STAGES;
    }

    async getAllProductionRequests(userId: number | undefined, hasManagementPermission: boolean | undefined, view: string | undefined) {
        if (!AppDataSource.isInitialized) throw new Error('Base de datos no disponible');
        const query = AppDataSource.getRepository(ProductionRequest).createQueryBuilder('request')
            .leftJoinAndSelect('request.customerData', 'customerData')
            .leftJoinAndSelect('request.assignedUser', 'assignedUser')
            .leftJoinAndSelect('request.materialRegisters', 'materialRegisters')
            .orderBy('request.requestDate', 'DESC');

        let filterByAssignedUser = true;
        if (hasManagementPermission && view === 'all') filterByAssignedUser = false;
        if (filterByAssignedUser) query.where('request.assignedUserId = :userId', { userId });
        if (!hasManagementPermission) query.andWhere('request.status NOT IN (:...closedStatuses)', { closedStatuses: ['completed', 'cancelled'] });

        return await query.getMany();
    }

    async getProducts() {
        if (!AppDataSource.isInitialized) throw new Error('Base de datos no disponible');
        return await AppDataSource.getRepository(Product).find();
    }

    async getRequestTypes() {
        return dynamicFormService.getRequestTypes();
    }

    async getInitialForm() {
        return dynamicFormService.getInitialForm();
    }

    private sanitizeFieldMetadata(meta: any): any {
        return dynamicFormService.sanitizeFieldMetadata(meta);
    }

    async getFormFields(formId: number, includeInactive: boolean = false) {
        return dynamicFormService.getFormFields(formId, includeInactive);
    }

    async createSubmission(
        formId: number,
        requesterUserId: number,
        values: Record<string, string>,
        targetFormIds?: number[],
        submissions?: { formId: number; values: Record<string, string> }[],
        targetTeamIds?: number[],
        targetTeams?: Array<{ teamId: number; subteamId?: number | null; assignmentMode?: 'leader' | 'random' | 'workflow' | 'subteam_random' }>,
        closingConfig?: { formId?: number | null; workflowId?: number | null }
    ) {
        if (!AppDataSource.isInitialized) throw new Error('Base de datos no disponible');

        return await AppDataSource.transaction(async (transactionManager) => {
            const subRepo = transactionManager.getRepository(DynamicFormSubmission);
            const valRepo = transactionManager.getRepository(DynamicFormFieldValue);
            const stageRepo = transactionManager.getRepository(DynamicWorkflowStage);
            const stateRepo = transactionManager.getRepository(DynamicSubmissionWorkflowState);
            const userRepo = transactionManager.getRepository(User);
            const teamRepo = transactionManager.getRepository(Team);

            if (submissions && submissions.length > 0) {

                const rootEntry = submissions[0];
                let rootForm: DynamicForm | null = null;
                let rootFormMeta: any = {};
                if (rootEntry.formId) {
                    rootForm = await transactionManager.getRepository(DynamicForm).findOne({ where: { id: rootEntry.formId } });
                    if (rootForm?.metadata) {
                        try {
                            rootFormMeta = typeof rootForm.metadata === 'object' ? rootForm.metadata : JSON.parse(rootForm.metadata);
                        } catch(e) {}
                    }
                }

                let effectiveClosingConfig: any = closingConfig;
                if (!effectiveClosingConfig && rootFormMeta.closingConfig) {
                    effectiveClosingConfig = rootFormMeta.closingConfig;
                }

                const isClosingRequired = !!(effectiveClosingConfig && effectiveClosingConfig.requireClosingStep === true);
                const closingWfId = isClosingRequired ? (effectiveClosingConfig?.closingWorkflowId || effectiveClosingConfig?.workflowId || null) : null;
                const closingFormId = isClosingRequired ? (effectiveClosingConfig?.closingFormId || effectiveClosingConfig?.formId || null) : null;
                const hasClosing = isClosingRequired && (!!closingWfId || !!closingFormId);

                const rootSub = subRepo.create({
                    formId: rootEntry.formId,
                    workflowId: closingWfId,
                    requesterUserId,
                    status: hasClosing ? 'In Progress' : 'Completed'
                });
                const savedRootSub = await subRepo.save(rootSub);

                const rootFields = await transactionManager.getRepository(DynamicFormField).find({
                    where: { formId: rootEntry.formId },
                    order: { displayOrder: 'ASC' }
                });
                for (const field of rootFields) {
                    const valueStr = rootEntry.values[field.name];
                    if (valueStr !== undefined && valueStr !== null) {
                        const fieldValue = valRepo.create({
                            submissionId: savedRootSub.id,
                            fieldId: field.id,
                            value: String(valueStr)
                        });
                        await valRepo.save(fieldValue);
                    }
                }

                for (let i = 1; i < submissions.length; i++) {
                    const entry = submissions[i];
                    const sibSub = subRepo.create({
                        formId: entry.formId,
                        requesterUserId,
                        parentSubmissionId: savedRootSub.id,
                        status: 'Completed'
                    });
                    const savedSibSub = await subRepo.save(sibSub);

                    const sibFields = await transactionManager.getRepository(DynamicFormField).find({
                        where: { formId: entry.formId },
                        order: { displayOrder: 'ASC' }
                    });
                    for (const field of sibFields) {
                        const valueStr = entry.values[field.name];
                        if (valueStr !== undefined && valueStr !== null) {
                            const fieldValue = valRepo.create({
                                submissionId: savedSibSub.id,
                                fieldId: field.id,
                                value: String(valueStr)
                            });
                            await valRepo.save(fieldValue);
                        }
                    }
                }

                let teamsToDispatch: Array<{ teamId: number; subteamId?: number | null; assignmentMode: 'leader' | 'random' | 'workflow' | 'subteam_random' }> = [];
                if (targetTeams && targetTeams.length > 0) {
                    teamsToDispatch = targetTeams.map(t => {
                        const isSubteam = (t.assignmentMode === 'subteam_random' || t.assignmentMode === 'random') && !!t.subteamId;
                        return {
                            teamId: t.teamId,
                            subteamId: isSubteam ? t.subteamId : null,
                            assignmentMode: isSubteam ? 'subteam_random' : (t.assignmentMode || 'leader')
                        };
                    });
                } else if (targetTeamIds && targetTeamIds.length > 0) {
                    teamsToDispatch = targetTeamIds.map(id => ({
                        teamId: id,
                        subteamId: null,
                        assignmentMode: 'leader'
                    }));
                }

                if (teamsToDispatch.length > 0) {
                    const formWfId: number | null = rootForm?.workflowId || null;

                    for (const teamTarget of teamsToDispatch) {
                        const team = await teamRepo.findOne({
                            where: { id: teamTarget.teamId },
                            relations: ['leader']
                        });
                        if (!team) continue;

                        let targetWfId = formWfId;
                        if (rootFormMeta.teamWorkflows && rootFormMeta.teamWorkflows[teamTarget.teamId]) {
                            targetWfId = rootFormMeta.teamWorkflows[teamTarget.teamId];
                        } else if (!targetWfId && team.defaultWorkflowId) {
                            targetWfId = team.defaultWorkflowId;
                        }

                        const childSub = subRepo.create({
                            formId: rootEntry.formId,
                            workflowId: targetWfId || null,
                            requesterUserId,
                            parentSubmissionId: savedRootSub.id,
                            status: 'Pending'
                        });
                        const savedChildSub = await subRepo.save(childSub);

                        for (const field of rootFields) {
                            const valueStr = rootEntry.values[field.name];
                            if (valueStr !== undefined && valueStr !== null) {
                                const fieldValue = valRepo.create({
                                    submissionId: savedChildSub.id,
                                    fieldId: field.id,
                                    value: String(valueStr)
                                });
                                await valRepo.save(fieldValue);
                            }
                        }

                        if (targetWfId) {
                            const firstStage = await stageRepo.findOne({
                                where: { workflowId: targetWfId, isDeleted: false },
                                order: { stepOrder: 'ASC', id: 'ASC' }
                            });

                            if (firstStage) {
                                savedChildSub.currentStageId = firstStage.id;
                                savedChildSub.status = 'In Progress';
                                await subRepo.save(savedChildSub);

                                const mode = teamTarget.assignmentMode || 'leader';

                                if (mode === 'workflow') {
                                    await this.createStageStates(transactionManager, savedChildSub, firstStage);
                                } else {
                                    let assignedUserId: number | null = null;

                                    const parsedSubteamId = Number(teamTarget.subteamId);
                                    const hasValidSubteam = Number.isInteger(parsedSubteamId) && parsedSubteamId > 0;

                                    if ((mode === 'subteam_random' || mode === 'random') && hasValidSubteam) {
                                        const subteamUserRepo = transactionManager.getRepository(SubteamUser);
                                        const subteamUsers = await subteamUserRepo.find({
                                            where: { subteamId: parsedSubteamId },
                                            relations: ['user']
                                        });
                                        const activeMembers = subteamUsers
                                            .map(su => su.user)
                                            .filter((u): u is User => !!u && (u.status === 1 || u.status === undefined || u.status === null));
                                        const pool = activeMembers.length > 0 ? activeMembers : subteamUsers.map(su => su.user).filter(Boolean);

                                        if (pool.length > 0) {
                                            const randomIndex = Math.floor(Math.random() * pool.length);
                                            assignedUserId = pool[randomIndex].id;
                                        } else {
                                            const subteam = await transactionManager.getRepository(Subteam).findOne({
                                                where: { id: parsedSubteamId }
                                            });
                                            assignedUserId = subteam?.leaderId || team.leaderId || null;
                                        }
                                    } else if (mode === 'leader') {
                                        assignedUserId = team.leaderId || null;
                                        if (!assignedUserId) {
                                            const teamMembers = await transactionManager.getRepository(User).find({
                                                where: { teamId: team.id }
                                            });
                                            const activeMembers = teamMembers.filter(u => u.status === 1 || u.status === undefined || u.status === null);
                                            const pool = activeMembers.length > 0 ? activeMembers : teamMembers;
                                            if (pool.length > 0) {
                                                const randomIndex = Math.floor(Math.random() * pool.length);
                                                assignedUserId = pool[randomIndex].id;
                                            }
                                        }
                                    } else if (mode === 'random') {
                                        const teamMembers = await transactionManager.getRepository(User).find({
                                            where: { teamId: team.id }
                                        });
                                        const activeMembers = teamMembers.filter(u => u.status === 1 || u.status === undefined || u.status === null);
                                        const pool = activeMembers.length > 0 ? activeMembers : teamMembers;
                                        if (pool.length > 0) {
                                            const randomIndex = Math.floor(Math.random() * pool.length);
                                            assignedUserId = pool[randomIndex].id;
                                        } else if (team.leaderId) {
                                            assignedUserId = team.leaderId;
                                        }
                                    }

                                    if (assignedUserId) {
                                        const nextState = stateRepo.create({
                                            submissionId: savedChildSub.id,
                                            stageId: firstStage.id,
                                            assignedUserId: assignedUserId,
                                            customFormIdToFill: firstStage.formIdToFill || null,
                                            status: 'Pending'
                                        });
                                        await stateRepo.save(nextState);

                                        let notifTarget = `el equipo ${team.name}`;
                                        if (teamTarget.subteamId && (mode === 'subteam_random' || mode === 'random')) {
                                            const subteam = await transactionManager.getRepository(Subteam).findOne({
                                                where: { id: teamTarget.subteamId }
                                            });
                                            if (subteam) {
                                                notifTarget = `el subequipo ${subteam.name} (${team.name})`;
                                            }
                                        }

                                        try {
                                            await notificationService.createNotification(
                                                assignedUserId,
                                                'Nueva Solicitud Asignada a tu Equipo',
                                                `Se ha asignado la tarea "${firstStage.name}" para ${notifTarget} (Solicitud #${savedChildSub.id}).`,
                                                'info',
                                                savedChildSub.id
                                            );
                                        } catch (err) {
                                            console.error('Error sending notification to assigned user:', err);
                                        }
                                    } else {
                                        await this.createStageStates(transactionManager, savedChildSub, firstStage);
                                    }
                                }
                            }
                        }
                    }
                } else if (targetFormIds && targetFormIds.length > 0) {
                    for (const targetFormId of targetFormIds) {
                        const targetForm = await transactionManager.getRepository(DynamicForm).findOne({ where: { id: targetFormId } });
                        if (!targetForm) continue;

                        const wfId = targetForm.workflowId;
                        const childSub = subRepo.create({
                            formId: targetFormId,
                            workflowId: wfId || null,
                            requesterUserId,
                            parentSubmissionId: savedRootSub.id,
                            status: 'Pending'
                        });
                        const savedChildSub = await subRepo.save(childSub);

                        const firstStage = await stageRepo.findOne({
                            where: [
                                { workflowId: wfId || -1, isDeleted: false },
                                { formId: targetFormId, isDeleted: false }
                            ],
                            order: { stepOrder: 'ASC', id: 'ASC' }
                        });

                        if (firstStage) {
                            savedChildSub.currentStageId = firstStage.id;
                            savedChildSub.status = 'In Progress';
                            await subRepo.save(savedChildSub);
                            await this.createStageStates(transactionManager, savedChildSub, firstStage);
                        }
                    }
                } else if (rootFormMeta.hideTargetTeamsSection === true) {
                    const defaultWfId = rootForm?.workflowId || null;
                    if (!defaultWfId) {
                        throw new Error('El formulario inicial configurado sin selección de equipos requiere un flujo de trabajo general por defecto.');
                    }

                    const childSub = subRepo.create({
                        formId: rootEntry.formId,
                        workflowId: defaultWfId,
                        requesterUserId,
                        parentSubmissionId: savedRootSub.id,
                        status: 'Pending'
                    });
                    const savedChildSub = await subRepo.save(childSub);

                    for (const field of rootFields) {
                        const valueStr = rootEntry.values[field.name];
                        if (valueStr !== undefined && valueStr !== null) {
                            const fieldValue = valRepo.create({
                                submissionId: savedChildSub.id,
                                fieldId: field.id,
                                value: String(valueStr)
                            });
                            await valRepo.save(fieldValue);
                        }
                    }

                    const firstStage = await stageRepo.findOne({
                        where: { workflowId: defaultWfId, isDeleted: false },
                        order: { stepOrder: 'ASC', id: 'ASC' }
                    });

                    if (!firstStage) {
                        throw new Error('El flujo de trabajo general por defecto configurado en este formulario no tiene etapas activas.');
                    }

                    savedChildSub.currentStageId = firstStage.id;
                    savedChildSub.status = 'In Progress';
                    await subRepo.save(savedChildSub);
                    await this.createStageStates(transactionManager, savedChildSub, firstStage);
                }
                return savedRootSub;
            }

            const form = await transactionManager.getRepository(DynamicForm).findOne({ where: { id: formId } });
            if (form && form.isInitialForm) {

                const submission = subRepo.create({
                    formId,
                    requesterUserId,
                    status: 'Completed'
                });
                const savedSubmission = await subRepo.save(submission);

                const fields = await transactionManager.getRepository(DynamicFormField).find({
                    where: { formId },
                    order: { displayOrder: 'ASC' }
                });

                for (const field of fields) {
                    let valueStr = values[field.name];
                    if (field.isReadOnly && field.defaultValueExpression) {
                        let evaluated = field.defaultValueExpression;
                        if (evaluated.includes('{{CURRENT_DATE_TIME}}')) {
                            const now = new Date();
                            const pad = (n: number) => n.toString().padStart(2, '0');
                            const formatted = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
                            evaluated = evaluated.replace(/\{\{CURRENT_DATE_TIME\}\}/g, formatted);
                        }
                        if (evaluated.includes('{{LOGGED_USER_NAME}}')) {
                            const requester = await userRepo.findOne({ where: { id: requesterUserId } });
                            evaluated = evaluated.replace(/\{\{LOGGED_USER_NAME\}\}/g, requester?.name || 'Usuario');
                        }
                        if (evaluated.includes('{{LOGGED_USER_EMAIL}}')) {
                            const requester = await userRepo.findOne({ where: { id: requesterUserId } });
                            evaluated = evaluated.replace(/\{\{LOGGED_USER_EMAIL\}\}/g, requester?.email || '');
                        }
                        if (evaluated.includes('{{LOGGED_USER_AREA}}')) {
                            const requester = await userRepo.findOne({
                                where: { id: requesterUserId },
                                relations: ['team']
                            });
                            evaluated = evaluated.replace(/\{\{LOGGED_USER_AREA\}\}/g, requester?.team?.name || '');
                        }
                        valueStr = evaluated;
                    }
                    if (valueStr !== undefined && valueStr !== null) {
                        const fieldValue = valRepo.create({
                            submissionId: savedSubmission.id,
                            fieldId: field.id,
                            value: String(valueStr)
                        });
                        await valRepo.save(fieldValue);
                    }
                }

                if (targetFormIds && targetFormIds.length > 0) {
                    for (const targetFormId of targetFormIds) {
                        const targetForm = await transactionManager.getRepository(DynamicForm).findOne({ where: { id: targetFormId } });
                        if (!targetForm) continue;

                        const childSub = subRepo.create({
                            formId: targetFormId,
                            requesterUserId,
                            parentSubmissionId: savedSubmission.id,
                            status: 'Pending'
                        });
                        const savedChildSub = await subRepo.save(childSub);

                        const firstStage = await stageRepo.findOne({
                            where: { formId: targetFormId, isDeleted: false },
                            order: { stepOrder: 'ASC', id: 'ASC' }
                        });

                        if (firstStage) {
                            savedChildSub.currentStageId = firstStage.id;
                            savedChildSub.status = 'In Progress';
                            await subRepo.save(savedChildSub);

                            await this.createStageStates(transactionManager, savedChildSub, firstStage);
                        }
                    }
                }
                return savedSubmission;
            }

            const submission = subRepo.create({
                formId,
                requesterUserId,
                status: 'Pending'
            });
            const savedSubmission = await subRepo.save(submission);

            const fields = await transactionManager.getRepository(DynamicFormField).find({
                where: { formId },
                order: { displayOrder: 'ASC' }
            });

            for (const field of fields) {
                let valueStr = values[field.name];

                if (field.isReadOnly && field.defaultValueExpression) {
                    let evaluated = field.defaultValueExpression;

                    if (evaluated.includes('{{CURRENT_DATE_TIME}}')) {
                        const now = new Date();
                        const pad = (n: number) => n.toString().padStart(2, '0');
                        const formatted = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
                        evaluated = evaluated.replace(/\{\{CURRENT_DATE_TIME\}\}/g, formatted);
                    }
                    if (evaluated.includes('{{LOGGED_USER_NAME}}')) {
                        const requester = await userRepo.findOne({ where: { id: requesterUserId } });
                        const name = requester?.name || 'Usuario';
                        evaluated = evaluated.replace(/\{\{LOGGED_USER_NAME\}\}/g, name);
                    }
                    if (evaluated.includes('{{LOGGED_USER_EMAIL}}')) {
                        const requester = await userRepo.findOne({ where: { id: requesterUserId } });
                        const email = requester?.email || '';
                        evaluated = evaluated.replace(/\{\{LOGGED_USER_EMAIL\}\}/g, email);
                    }
                    if (evaluated.includes('{{LOGGED_USER_AREA}}')) {
                        const requester = await userRepo.findOne({
                            where: { id: requesterUserId },
                            relations: ['team']
                        });
                        const area = requester?.team?.name || '';
                        evaluated = evaluated.replace(/\{\{LOGGED_USER_AREA\}\}/g, area);
                    }
                    valueStr = evaluated;
                }

                if (valueStr !== undefined && valueStr !== null) {
                    const fieldValue = valRepo.create({
                        submissionId: savedSubmission.id,
                        fieldId: field.id,
                        value: String(valueStr)
                    });
                    await valRepo.save(fieldValue);
                }
            }

            const firstStage = await stageRepo.findOne({
                where: { formId, isDeleted: false },
                order: { stepOrder: 'ASC', id: 'ASC' }
            });

            if (firstStage) {
                savedSubmission.currentStageId = firstStage.id;
                savedSubmission.status = 'In Progress';
                await subRepo.save(savedSubmission);

                let assigneeUserId: number | null = null;
                if (firstStage.assigneeType === 'specific_user') {
                    assigneeUserId = firstStage.assigneeUserId;
                } else if (firstStage.assigneeType === 'requester') {
                    assigneeUserId = requesterUserId;
                } else if (firstStage.assigneeType === 'requester_boss') {
                    const requester = await userRepo.findOne({ where: { id: requesterUserId } });
                    assigneeUserId = requester?.bossId || null;
                } else if (firstStage.assigneeType === 'previous_stage_actioner') {
                    assigneeUserId = requesterUserId;
                } else if (firstStage.assigneeType === 'previous_stage_team_random') {
                    const requester = await userRepo.findOne({ where: { id: requesterUserId } });
                    if (requester?.teamId) {
                        assigneeUserId = await this.resolveTeamUser(AppDataSource.manager, requester.teamId, 'random', !!firstStage.excludeTeamLeader, requesterUserId);
                    }
                } else if (firstStage.assigneeType === 'team_leader' && firstStage.assigneeTeamId) {
                    assigneeUserId = await this.resolveTeamUser(AppDataSource.manager, firstStage.assigneeTeamId, 'leader');
                } else if (firstStage.assigneeType === 'subteam_random' && firstStage.assigneeSubteamId) {
                    const subteamUserRepo = AppDataSource.manager.getRepository(SubteamUser);
                    const subteamUsers = await subteamUserRepo.find({
                        where: { subteamId: firstStage.assigneeSubteamId },
                        relations: ['user']
                    });
                    const activeUsers = subteamUsers
                        .map((su: any) => su.user)
                        .filter((u: any) => !!u && (u.status === 1 || u.status === undefined || u.status === null));
                    
                    let candidates = activeUsers;
                    if (firstStage.excludeTeamLeader) {
                        const subteam = await AppDataSource.manager.getRepository(Subteam).findOne({ where: { id: firstStage.assigneeSubteamId } });
                        const team = firstStage.assigneeTeamId ? await AppDataSource.manager.getRepository(Team).findOne({ where: { id: firstStage.assigneeTeamId } }) : null;
                        const leadersToExclude = new Set([subteam?.leaderId, team?.leaderId].filter(Boolean));
                        const nonLeaders = activeUsers.filter((u: any) => !leadersToExclude.has(u.id));
                        if (nonLeaders.length > 0) candidates = nonLeaders;
                    }

                    if (candidates.length > 0) {
                        const randomIndex = Math.floor(Math.random() * candidates.length);
                        assigneeUserId = candidates[randomIndex].id;
                    } else {
                        throw new Error(`El subequipo asignado a la etapa "${firstStage.name}" no tiene integrantes activos disponibles.`);
                    }
                } else if (firstStage.assigneeType === 'team' && firstStage.assigneeTeamId) {

                    const teamUsers = await userRepo.find({
                        where: { teamId: firstStage.assigneeTeamId, status: 1 }
                    });
                    if (teamUsers.length > 0) {
                        const workloads = await Promise.all(teamUsers.map(async (u) => {
                            const count = await stateRepo.count({
                                where: { assignedUserId: u.id, status: 'Pending' }
                            });
                            return { userId: u.id, count };
                        }));
                        workloads.sort((a, b) => a.count - b.count);
                        assigneeUserId = workloads[0].userId;
                    } else {
                        throw new Error(`El equipo asignado a la etapa "${firstStage.name}" no tiene integrantes activos disponibles.`);
                    }
                }

                if (!assigneeUserId) {
                    throw new Error(`No se pudo determinar el usuario responsable para la etapa "${firstStage.name}" (tipo de asignación: ${firstStage.assigneeType}).`);
                }

                const state = stateRepo.create({
                    submissionId: savedSubmission.id,
                    stageId: firstStage.id,
                    assignedUserId: assigneeUserId,
                    status: 'Pending'
                });
                await stateRepo.save(state);

                try {
                    await notificationService.createNotification(
                        assigneeUserId,
                        'Nueva Tarea de Flujo Asignada',
                        `Se te ha asignado la tarea: "${firstStage.name}" (Solicitud #${savedSubmission.id})`,
                        'info',
                        savedSubmission.id
                    );
                } catch (err) {
                    console.error('Error sending notification:', err);
                }
            }

            return savedSubmission;
        });
    }

    private async buildSubmissionTopology(): Promise<{
        parentById: Map<number, number | null>;
        childrenByParent: Map<number, number[]>;
        getRootId: (subId: number) => number;
        getDescendantIds: (subId: number) => Set<number>;
        getFullTreeIds: (subId: number) => Set<number>;
        getFlowTreeIds: (subId: number) => Set<number>;
    }> {
        const subRepo = AppDataSource.getRepository(DynamicFormSubmission);
        const rows = await subRepo.find({ select: ['id', 'parentSubmissionId'] });
        const parentById = new Map<number, number | null>();
        const childrenByParent = new Map<number, number[]>();

        for (const row of rows) {
            parentById.set(row.id, row.parentSubmissionId || null);
            if (row.parentSubmissionId) {
                const list = childrenByParent.get(row.parentSubmissionId) || [];
                list.push(row.id);
                childrenByParent.set(row.parentSubmissionId, list);
            }
        }

        const getRootId = (subId: number): number => {
            let curr = subId;
            const visited = new Set<number>();
            while (curr && !visited.has(curr)) {
                visited.add(curr);
                const pId = parentById.get(curr);
                if (pId) {
                    curr = pId;
                } else {
                    break;
                }
            }
            return curr;
        };

        const getDescendantIds = (subId: number): Set<number> => {
            const ids = new Set<number>([subId]);
            const queue = [subId];
            while (queue.length > 0) {
                const pId = queue.shift()!;
                const children = childrenByParent.get(pId) || [];
                for (const cId of children) {
                    if (!ids.has(cId)) {
                        ids.add(cId);
                        queue.push(cId);
                    }
                }
            }
            return ids;
        };

        const getFullTreeIds = (subId: number): Set<number> => {
            const rootId = getRootId(subId);
            return getDescendantIds(rootId);
        };

        const getFlowTreeIds = (subId: number): Set<number> => {
            const ids = getDescendantIds(subId);
            let curr: number | null | undefined = parentById.get(subId);
            const visited = new Set<number>([subId]);
            while (curr && !visited.has(curr)) {
                visited.add(curr);
                ids.add(curr);
                curr = parentById.get(curr);
            }
            return ids;
        };

        return { parentById, childrenByParent, getRootId, getDescendantIds, getFullTreeIds, getFlowTreeIds };
    }

    async getSubmissions(userId: number, options?: {
        page?: number;
        limit?: number;
        search?: string;
        forms?: string[];
        status?: string[];
        dateFrom?: string;
        dateTo?: string;
        requester?: string;
        excludePendingForUser?: boolean;
        allUsers?: boolean;
    }) {
        if (!AppDataSource.isInitialized) throw new Error('Base de datos no disponible');
        const stateRepo = AppDataSource.getRepository(DynamicSubmissionWorkflowState);
        const subRepo = AppDataSource.getRepository(DynamicFormSubmission);
        const topology = await this.buildSubmissionTopology();

        let submissions: DynamicFormSubmission[] = [];

        if (options?.allUsers) {
            submissions = await subRepo.find({
                relations: ['form', 'currentStage', 'workflow', 'requesterUser'],
                order: { createdAt: 'DESC' }
            });
        } else {
            const states = await stateRepo.find({
                where: [
                    { assignedUserId: userId },
                    { actionedByUserId: userId }
                ],
                select: ['submissionId']
            });
            const directSubIds = new Set<number>(states.map(s => s.submissionId).filter(Boolean));

            const userCreatedSubs = await subRepo.find({
                where: { requesterUserId: userId },
                select: ['id']
            });
            userCreatedSubs.forEach(s => directSubIds.add(s.id));

            if (directSubIds.size === 0) {
                return options?.page || options?.limit ? { data: [], total: 0, page: options?.page || 1, limit: options?.limit || 12, totalPages: 0 } : [];
            }

            const allTreeIds = new Set<number>();
            for (const subId of directSubIds) {
                const tree = topology.getFullTreeIds(subId);
                tree.forEach(id => allTreeIds.add(id));
            }

            submissions = await subRepo.find({
                where: { id: In(Array.from(allTreeIds)) },
                relations: ['form', 'currentStage', 'workflow', 'requesterUser'],
                order: { createdAt: 'DESC' }
            });
        }

        const subMap = new Map<number, DynamicFormSubmission>();
        submissions.forEach(s => subMap.set(s.id, s));

        const mainSubmissions = submissions.filter(sub => {
            const isEntryContainer = sub.parentSubmissionId === null && !sub.workflowId;
            let isInternalSubflow = false;
            if (sub.parentSubmissionId) {
                const parent = subMap.get(sub.parentSubmissionId);
                if (parent && (parent.workflowId !== null || parent.currentStageId !== null)) {
                    isInternalSubflow = true;
                }
            }
            return !isEntryContainer && !isInternalSubflow;
        });

        // 1. Excluir solicitudes que tienen tareas pendientes asignadas al usuario para evitar duplicidad (solo si no es allUsers)
        let candidateSubmissions = mainSubmissions;
        if (options?.excludePendingForUser !== false && !options?.allUsers) {
            const userPendingStates = await stateRepo.find({
                where: { assignedUserId: userId, status: 'Pending' },
                select: ['submissionId']
            });
            const directlyPendingSubIds = new Set<number>();
            for (const ps of userPendingStates) {
                if (ps.submissionId) {
                    directlyPendingSubIds.add(ps.submissionId);
                    let curr = subMap.get(ps.submissionId);
                    while (curr && curr.parentSubmissionId) {
                        const parent = subMap.get(curr.parentSubmissionId);
                        if (parent && (parent.workflowId !== null || parent.currentStageId !== null)) {
                            directlyPendingSubIds.add(parent.id);
                            curr = parent;
                        } else {
                            break;
                        }
                    }
                }
            }
            candidateSubmissions = candidateSubmissions.filter(s => {
                // Las solicitudes completadas, aprobadas, eliminadas o canceladas NUNCA deben excluirse del historial
                if (s.status === 'Completed' || s.status === 'Approved' || s.status === 'Deleted' || s.status === 'Cancelled') {
                    return true;
                }
                return !directlyPendingSubIds.has(s.id);
            });
        }

        // 2. Ordenar: Activas primero, luego fecha descendente
        candidateSubmissions.sort((a, b) => {
            const aActive = a.status !== 'Completed' && a.status !== 'Approved' && a.status !== 'Deleted' && a.status !== 'Cancelled';
            const bActive = b.status !== 'Completed' && b.status !== 'Approved' && b.status !== 'Deleted' && b.status !== 'Cancelled';
            if (aActive && !bActive) return -1;
            if (!aActive && bActive) return 1;
            return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        });

        // 3. Aplicar Filtro de Formularios (incluyendo formularios del árbol de la solicitud)
        if (options?.forms && options.forms.length > 0) {
            const formSet = new Set(options.forms.map(f => f.toLowerCase().trim()));
            candidateSubmissions = candidateSubmissions.filter(s => {
                if (s.form?.name && formSet.has(s.form.name.toLowerCase().trim())) return true;
                const treeIds = topology.getFlowTreeIds(s.id);
                for (const tId of treeIds) {
                    const tSub = subMap.get(tId);
                    if (tSub?.form?.name && formSet.has(tSub.form.name.toLowerCase().trim())) return true;
                }
                return false;
            });
        }

        // 4. Aplicar Filtro de Estado
        if (options?.status && options.status.length > 0) {
            const statuses = options.status.map(st => st.toLowerCase().trim());
            candidateSubmissions = candidateSubmissions.filter(s => {
                const subSt = (s.status || '').toLowerCase();
                return statuses.some(st => {
                    if (st === 'pending_me') return false;
                    if (st === 'completed') return subSt === 'completed' || subSt === 'approved';
                    if (st === 'in_progress') return subSt === 'in progress' || subSt === 'in_progress';
                    if (st === 'rejected') return subSt === 'rejected';
                    if (st === 'deleted') return subSt === 'deleted';
                    if (st === 'cancelled' || st === 'canceled') return subSt === 'cancelled';
                    if (st === 'pending') return subSt === 'pending';
                    if (st === 'blocked') return subSt === 'blocked';
                    return subSt === st;
                });
            });
        }

        // 5. Aplicar Filtro de Solicitante (incluyendo solicitante de la solicitud raíz padre)
        if (options?.requester && options.requester.trim()) {
            const reqQ = options.requester.toLowerCase().trim();
            candidateSubmissions = candidateSubmissions.filter(s => {
                const rootParent = s.parentSubmissionId ? (subMap.get(topology.getRootId(s.id)) || subMap.get(s.parentSubmissionId)) : null;
                const effectiveReq = s.requesterUser || rootParent?.requesterUser;
                const name = (effectiveReq?.name || '').toLowerCase();
                const email = (effectiveReq?.email || '').toLowerCase();
                return name.includes(reqQ) || email.includes(reqQ);
            });
        }

        // 6. Aplicar Filtro de Fechas
        if (options?.dateFrom) {
            const from = new Date(options.dateFrom);
            if (!isNaN(from.getTime())) {
                from.setHours(0, 0, 0, 0);
                candidateSubmissions = candidateSubmissions.filter(s => new Date(s.createdAt) >= from);
            }
        }
        if (options?.dateTo) {
            const to = new Date(options.dateTo);
            if (!isNaN(to.getTime())) {
                to.setHours(23, 59, 59, 999);
                candidateSubmissions = candidateSubmissions.filter(s => new Date(s.createdAt) <= to);
            }
        }

        // 7. Aplicar Búsqueda Global (ID, consecutivo, nombre formulario, etapa, solicitante, responsable y campos del árbol de la solicitud)
        if (options?.search && options.search.trim()) {
            const cleanQ = options.search.toLowerCase().trim();
            const isHashId = cleanQ.startsWith('#');
            const searchNum = isHashId ? cleanQ.replace('#', '').trim() : cleanQ;

            const allCandidateTreeIds = new Set<number>();
            for (const s of candidateSubmissions) {
                topology.getFlowTreeIds(s.id).forEach(id => allCandidateTreeIds.add(id));
            }
            const candidateTreeIdArray = Array.from(allCandidateTreeIds);

            const subIdsWithMatchingValues = new Set<number>();
            const subIdsWithMatchingStates = new Set<number>();
            if (candidateTreeIdArray.length > 0) {
                const matchingVals = await AppDataSource.getRepository(DynamicFormFieldValue)
                    .createQueryBuilder('val')
                    .where('LOWER(val.value) LIKE :q', { q: `%${cleanQ}%` })
                    .andWhere('val.submissionId IN (:...ids)', { ids: candidateTreeIdArray })
                    .select('val.submissionId', 'submissionId')
                    .getRawMany();
                matchingVals.forEach(m => subIdsWithMatchingValues.add(Number(m.submissionId)));

                const matchingStates = await stateRepo
                    .createQueryBuilder('st')
                    .leftJoin('st.stage', 'stage')
                    .leftJoin('st.assignedUser', 'assignedUser')
                    .where('st.submissionId IN (:...ids)', { ids: candidateTreeIdArray })
                    .andWhere('(LOWER(stage.name) LIKE :q OR LOWER(assignedUser.name) LIKE :q OR LOWER(assignedUser.email) LIKE :q)', { q: `%${cleanQ}%` })
                    .select('st.submissionId', 'submissionId')
                    .getRawMany();
                matchingStates.forEach(m => subIdsWithMatchingStates.add(Number(m.submissionId)));
            }

            candidateSubmissions = candidateSubmissions.filter(s => {
                const treeIds = topology.getFlowTreeIds(s.id);
                for (const tId of treeIds) {
                    const tIdStr = String(tId);
                    if (isHashId ? tIdStr === searchNum : tIdStr.includes(searchNum)) return true;
                    if (subIdsWithMatchingValues.has(tId) || subIdsWithMatchingStates.has(tId)) return true;
                    const tSub = subMap.get(tId);
                    if (tSub?.form?.name && tSub.form.name.toLowerCase().includes(cleanQ)) return true;
                    if (tSub?.requesterUser?.name && tSub.requesterUser.name.toLowerCase().includes(cleanQ)) return true;
                    if (tSub?.requesterUser?.email && tSub.requesterUser.email.toLowerCase().includes(cleanQ)) return true;
                }
                if (s.consecutive && s.consecutive.toLowerCase().includes(cleanQ)) return true;
                if (s.currentStage?.name && s.currentStage.name.toLowerCase().includes(cleanQ)) return true;
                return false;
            });
        }

        const total = candidateSubmissions.length;
        const page = options?.page ? Math.max(1, options.page) : 1;
        const limit = options?.limit ? Math.max(1, options.limit) : 12;
        const pagedSubmissions = (options?.page || options?.limit)
            ? candidateSubmissions.slice((page - 1) * limit, page * limit)
            : candidateSubmissions;

        const pagedTreeIds = new Set<number>();
        for (const sub of pagedSubmissions) {
            topology.getFlowTreeIds(sub.id).forEach(id => pagedTreeIds.add(id));
        }

        const allStatesForPaged = pagedTreeIds.size > 0 ? await stateRepo.find({
            where: { submissionId: In(Array.from(pagedTreeIds)) },
            relations: ['assignedUser', 'actionedByUser', 'stage', 'stage.workflow', 'stage.formToFill', 'submission', 'submission.form'],
            order: { id: 'ASC' }
        }) : [];

        const allActiveStates = allStatesForPaged.filter(s => s.status === 'Pending');

        const valRepo = AppDataSource.getRepository(DynamicFormFieldValue);
        const allValues = pagedTreeIds.size > 0 ? await valRepo.find({
            where: { submissionId: In(Array.from(pagedTreeIds)) },
            relations: ['field', 'field.form'],
            order: { id: 'ASC' }
        }) : [];

        const results = pagedSubmissions.map((sub) => {
            const treeSubIds = topology.getFlowTreeIds(sub.id);
            const activeStatesForThisSub = allActiveStates.filter(s => treeSubIds.has(s.submissionId));
            const statesForThisSubTree = allStatesForPaged.filter(s => treeSubIds.has(s.submissionId));
            const returnableStages = this.getReturnableStages(sub, statesForThisSubTree);

            const rootParent = sub.parentSubmissionId ? (subMap.get(topology.getRootId(sub.id)) || subMap.get(sub.parentSubmissionId)) : null;
            const effectiveRequesterUserId = sub.requesterUserId || rootParent?.requesterUserId || null;
            const effectiveRequesterUser = (sub as any).requesterUser || (rootParent as any)?.requesterUser || null;

            let assigneeName = 'Sin Asignar';
            let assigneeEmail: string | undefined = undefined;
            let displayStageName = 'Sin Asignar';

            let users = activeStatesForThisSub.map(s => s.assignedUser).filter(Boolean);
            if (users.length > 0) {
                assigneeName = Array.from(new Set(users.map(u => u.name))).join(', ');
                assigneeEmail = Array.from(new Set(users.map(u => u.email))).join(', ');
            }

            if (sub.status === 'Deleted') {
                displayStageName = 'Eliminada';
                assigneeName = 'Ninguno';
                assigneeEmail = undefined;
            } else if (sub.status === 'Cancelled') {
                displayStageName = 'Cancelada';
                assigneeName = 'Ninguno';
                assigneeEmail = undefined;
            } else if (activeStatesForThisSub.length > 0) {
                const stageNames = activeStatesForThisSub.map(st => {
                    if (st.stage) {
                        if (st.stage.workflow && sub.workflowId && st.stage.workflowId !== sub.workflowId) {
                            const parentStageName = sub.currentStage?.name || (st.submission?.form ? st.submission.form.name : 'Subflujo');
                            return `${parentStageName} (${st.stage.workflow.name}: ${st.stage.name})`;
                        } else if (st.submissionId !== sub.id && st.submission?.form) {
                            return `${st.submission.form.name}: ${st.stage.name}`;
                        }
                        return st.stage.name;
                    } else if (st.customFormIdToFill) {
                        return 'Cierre de la Solicitud';
                    }
                    return sub.currentStage ? sub.currentStage.name : (sub.status === 'Completed' ? 'Completado' : 'En Proceso');
                });
                displayStageName = Array.from(new Set(stageNames)).join(', ');
            } else {
                if (sub.status === 'Completed') {
                    displayStageName = 'Completado';
                } else if (sub.status === 'Rejected') {
                    displayStageName = 'Devuelta para Corrección';
                } else if (sub.status === 'Blocked') {
                    displayStageName = 'Bloqueada';
                } else if (sub.currentStage) {
                    displayStageName = sub.currentStage.name;
                } else {
                    displayStageName = sub.status === 'In Progress' ? 'En Proceso' : sub.status;
                }
            }

            const subValues = allValues.filter(v => treeSubIds.has(v.submissionId));
            const cardFieldsMap = new Map<number, { label: string; value: string; fieldType: string; metadata?: any; displayOrder: number }>();
            for (const v of subValues) {
                if (v && v.field && v.value !== undefined && v.value !== null && v.value !== '') {
                    let parsedMeta: any = v.field.metadata;
                    if (parsedMeta && typeof parsedMeta === 'string') {
                        try { parsedMeta = JSON.parse(parsedMeta); } catch (e) {}
                    }
                    if (parsedMeta && (parsedMeta.showInCard === true || parsedMeta.showInCard === 'true')) {
                        cardFieldsMap.set(v.field.id, {
                            label: v.field.label,
                            value: v.value,
                            fieldType: v.field.type,
                            metadata: parsedMeta,
                            displayOrder: v.field.displayOrder ?? 0
                        });
                    }
                }
            }
            const cardFields = Array.from(cardFieldsMap.values())
                .sort((a, b) => a.displayOrder - b.displayOrder)
                .map(cf => ({ label: cf.label, value: cf.value, fieldType: cf.fieldType, metadata: cf.metadata }));

            const activePendingStates = (sub.status === 'Deleted' || sub.status === 'Cancelled')
                ? []
                : activeStatesForThisSub.map(st => ({
                    stateId: st.id,
                    submissionId: st.submissionId,
                    stageId: st.stageId || st.stage?.id || null,
                    stageName: st.stage?.name || (st.customFormIdToFill ? 'Cierre de la Solicitud' : (sub.currentStage?.name || 'Etapa en curso')),
                    assignedUserId: st.assignedUserId,
                    assignedUserName: st.assignedUser?.name || 'Sin Asignar',
                    assignedUserEmail: st.assignedUser?.email || ''
                }));

            return {
                id: sub.id,
                formName: sub.form ? sub.form.name : 'Solicitud',
                createdAt: sub.createdAt,
                stageName: displayStageName,
                status: sub.status,
                requesterUserId: effectiveRequesterUserId,
                requesterName: effectiveRequesterUser ? effectiveRequesterUser.name : (effectiveRequesterUserId ? `Usuario #${effectiveRequesterUserId}` : 'Usuario'),
                requesterEmail: effectiveRequesterUser ? effectiveRequesterUser.email : '',
                assigneeName,
                assigneeEmail,
                activePendingStates,
                consecutive: sub.consecutive,
                icon: sub.form ? sub.form.icon : undefined,
                cardFields,
                returnableStages
            };
        });

        if (options?.page || options?.limit) {
            return {
                data: results,
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit)
            };
        }

        return results;
    }

    async getSubmissionTreeIds(submissionId: number): Promise<number[]> {
        const topology = await this.buildSubmissionTopology();
        return Array.from(topology.getFullTreeIds(submissionId));
    }

    async getAncestorSubmissions(submissionId: number): Promise<DynamicFormSubmission[]> {
        const subRepo = AppDataSource.getRepository(DynamicFormSubmission);
        const ancestors: DynamicFormSubmission[] = [];
        let currId: number | null = submissionId;
        const visited = new Set<number>();

        while (currId && !visited.has(currId)) {
            visited.add(currId);
            const curr: any = await subRepo.findOne({
                where: { id: currId },
                relations: ['form', 'requesterUser']
            });
            if (curr && curr.parentSubmissionId) {
                const parent = await subRepo.findOne({
                    where: { id: curr.parentSubmissionId },
                    relations: ['form', 'requesterUser']
                });
                if (parent) {
                    ancestors.unshift(parent);
                    currId = parent.id;
                } else {
                    break;
                }
            } else {
                break;
            }
        }
        return ancestors;
    }

    private getFlowSubmissionIds(sub: DynamicFormSubmission, allStatesToInclude: DynamicSubmissionWorkflowState[]): Set<number> {
        const flowSubIds = new Set<number>([sub.id]);

        // If sub is an internal subflow of a parent submission that itself has workflow states, include that parent
        let currParentId = sub.parentSubmissionId;
        const visitedUp = new Set<number>([sub.id]);
        while (currParentId && !visitedUp.has(currParentId)) {
            visitedUp.add(currParentId);
            const parentHasStates = allStatesToInclude.some(s => s.submissionId === currParentId);
            if (parentHasStates) {
                flowSubIds.add(currParentId);
                const parentState = allStatesToInclude.find(s => s.submissionId === currParentId);
                currParentId = (parentState as any)?.submission?.parentSubmissionId || null;
            } else {
                break;
            }
        }

        // Include all descendant submissions that belong to this flow branch
        let added = true;
        while (added) {
            added = false;
            for (const st of allStatesToInclude) {
                const stSub = (st as any).submission;
                if (stSub && stSub.parentSubmissionId && flowSubIds.has(stSub.parentSubmissionId) && !flowSubIds.has(stSub.id)) {
                    flowSubIds.add(stSub.id);
                    added = true;
                }
            }
        }

        return flowSubIds;
    }

    private getReturnableStages(sub: DynamicFormSubmission, allStatesToInclude: DynamicSubmissionWorkflowState[]) {
        if (!sub || ['Deleted', 'Cancelled', 'Blocked'].includes(sub.status)) {
            return [];
        }

        const flowSubIds = this.getFlowSubmissionIds(sub, allStatesToInclude);
        const pendingStatesInFlow = allStatesToInclude.filter(
            st => flowSubIds.has(st.submissionId) && st.status === 'Pending'
        );

        if (pendingStatesInFlow.length === 0) {
            return [];
        }

        const pendingStageKeys = new Set<string>(
            pendingStatesInFlow
                .filter(ps => ps.stageId != null)
                .map(ps => `${ps.submissionId}_${ps.stageId}`)
        );

        const stageMap = new Map<string, {
            key: string;
            stageId: number;
            submissionId: number;
            stageName: string;
            stepOrder: number;
            workflowId: number | null;
            workflowName: string | null;
            formName: string | null;
            ownerUserId: number | null;
            ownerUserName: string;
            ownerUserEmail: string;
            lastApprovedAt: Date;
            firstSeenOrder: number;
            hasMainOwnerState: boolean;
            displayLabel: string;
        }>();

        let orderCounter = 0;

        for (const cState of allStatesToInclude) {
            if (!flowSubIds.has(cState.submissionId)) continue;
            if (cState.status !== 'Approved') continue;
            if (!cState.stageId || !cState.stage || cState.stage.isDeleted) continue;

            const key = `${cState.submissionId}_${cState.stageId}`;
            if (pendingStageKeys.has(key)) continue;

            // Check if there is an active pending state in the same submission & workflow
            const sameWfPending = pendingStatesInFlow.filter(
                ps => ps.submissionId === cState.submissionId && ps.stage && ps.stage.workflowId === cState.stage.workflowId
            );
            if (sameWfPending.length > 0) {
                const minPendingStepOrder = Math.min(...sameWfPending.map(ps => ps.stage.stepOrder ?? 999999));
                if ((cState.stage.stepOrder ?? 0) >= minPendingStepOrder) {
                    continue;
                }
            } else {
                // Different workflow or closing step: must have been approved prior to the pending state
                const maxPendingId = Math.max(...pendingStatesInFlow.map(ps => ps.id));
                if (cState.id >= maxPendingId) {
                    continue;
                }
            }

            const user = cState.actionedByUser || cState.assignedUser;
            const userId = cState.actionedByUserId || cState.assignedUserId || null;
            const userName = user?.name || 'Sin Asignar';
            const userEmail = user?.email || '';
            const isMainStageState = !cState.customFormIdToFill || cState.customFormIdToFill === cState.stage.formIdToFill;

            const existing = stageMap.get(key);
            const firstSeenOrder = existing ? existing.firstSeenOrder : (++orderCounter);

            // Preserve main owner if a multi-form stage had recipient sub-states
            const keepExistingOwner = existing && existing.hasMainOwnerState && !isMainStageState;
            const finalOwnerId = keepExistingOwner ? existing.ownerUserId : userId;
            const finalOwnerName = keepExistingOwner ? existing.ownerUserName : userName;
            const finalOwnerEmail = keepExistingOwner ? existing.ownerUserEmail : userEmail;
            const finalHasMainOwner = (existing?.hasMainOwnerState || false) || isMainStageState;

            const wfName = cState.stage.workflow?.name || null;
            const subFormName = (cState as any).submission?.form?.name || null;
            let prefix = '';
            if (cState.submissionId !== sub.id && subFormName) {
                prefix = `${subFormName} · `;
            } else if (wfName && sub.workflowId && cState.stage.workflowId !== sub.workflowId) {
                prefix = `${wfName} · `;
            }

            const stepNum = cState.stage.stepOrder || firstSeenOrder;
            const displayLabel = `${prefix}Etapa ${stepNum}: ${cState.stage.name} (Responsable: ${finalOwnerName})`;

            stageMap.set(key, {
                key,
                stageId: cState.stageId,
                submissionId: cState.submissionId,
                stageName: cState.stage.name,
                stepOrder: cState.stage.stepOrder || firstSeenOrder,
                workflowId: cState.stage.workflowId || null,
                workflowName: wfName,
                formName: cState.stage.formToFill?.name || subFormName || null,
                ownerUserId: finalOwnerId,
                ownerUserName: finalOwnerName,
                ownerUserEmail: finalOwnerEmail,
                lastApprovedAt: cState.updatedAt,
                firstSeenOrder,
                hasMainOwnerState: finalHasMainOwner,
                displayLabel
            });
        }

        return Array.from(stageMap.values())
            .sort((a, b) => a.firstSeenOrder - b.firstSeenOrder)
            .map(({ hasMainOwnerState, firstSeenOrder, ...rest }) => rest);
    }

    private getInitialFormIds(
        currentSub: DynamicFormSubmission,
        parentSubmissions: DynamicFormSubmission[]
    ): Set<number> {
        const rootSub = parentSubmissions.length > 0 ? parentSubmissions[0] : currentSub;
        return new Set<number>([rootSub.formId]);
    }

    async ensureStagePrioritiesTable(): Promise<void> {
        if (!AppDataSource.isInitialized) return;
        await AppDataSource.query(`
            IF OBJECT_ID(N'[dbo].[DynamicStageUserPriorities]', N'U') IS NULL
            BEGIN
                CREATE TABLE [DynamicStageUserPriorities] (
                    [Id] int NOT NULL IDENTITY(1,1),
                    [SubmissionId] int NOT NULL,
                    [StateId] int NOT NULL,
                    [StageId] int NULL,
                    [UserId] int NOT NULL,
                    [Priority] nvarchar(20) NOT NULL,
                    [CreatedAt] datetime NOT NULL CONSTRAINT [DF_DynamicStageUserPriorities_CreatedAt] DEFAULT getdate(),
                    [UpdatedAt] datetime NOT NULL CONSTRAINT [DF_DynamicStageUserPriorities_UpdatedAt] DEFAULT getdate(),
                    CONSTRAINT [PK_DynamicStageUserPriorities] PRIMARY KEY ([Id]),
                    CONSTRAINT [UQ_DynamicStageUserPriorities_State_User] UNIQUE ([StateId], [UserId]),
                    CONSTRAINT [CK_DynamicStageUserPriorities_Priority] CHECK ([Priority] IN (N'Alta', N'Media', N'Baja')),
                    CONSTRAINT [FK_DynamicStageUserPriorities_Submission] FOREIGN KEY ([SubmissionId]) REFERENCES [DynamicFormSubmissions]([Id]),
                    CONSTRAINT [FK_DynamicStageUserPriorities_State] FOREIGN KEY ([StateId]) REFERENCES [DynamicSubmissionWorkflowState]([Id]),
                    CONSTRAINT [FK_DynamicStageUserPriorities_User] FOREIGN KEY ([UserId]) REFERENCES [Users]([Id])
                );
                CREATE INDEX [IX_DynamicStageUserPriorities_User_State] ON [DynamicStageUserPriorities]([UserId], [StateId]);
                CREATE INDEX [IX_DynamicStageUserPriorities_SubmissionId] ON [DynamicStageUserPriorities]([SubmissionId]);
            END
        `);
    }

    private normalizeStagePriority(raw: unknown): StagePriorityLevel | null {
        if (raw === null || raw === undefined || String(raw).trim() === '') {
            return null;
        }
        const normalized = String(raw).trim().toLowerCase();
        if (normalized === 'alta' || normalized === 'high') return 'Alta';
        if (normalized === 'media' || normalized === 'medium') return 'Media';
        if (normalized === 'baja' || normalized === 'low') return 'Baja';
        const err: any = new Error('Prioridad inválida. Los valores permitidos son: Alta, Media, Baja o null.');
        err.statusCode = 400;
        throw err;
    }

    private getPrioritySortWeight(priority: StagePriorityLevel | null | undefined): number {
        if (priority === 'Alta') return 1;
        if (priority === 'Media') return 2;
        if (priority === 'Baja') return 3;
        return 4;
    }

    private async loadStagePrioritiesMap(
        stateIds: number[]
    ): Promise<Map<number, { userId: number; priority: StagePriorityLevel; updatedAt: Date }>> {
        const result = new Map<number, { userId: number; priority: StagePriorityLevel; updatedAt: Date }>();
        const uniqueIds = Array.from(new Set(stateIds.filter(id => Number.isFinite(id) && id > 0)));
        if (uniqueIds.length === 0) return result;

        try {
            const prioRepo = AppDataSource.getRepository(DynamicStageUserPriority);
            const rows = await prioRepo.find({
                where: { stateId: In(uniqueIds) }
            });
            for (const row of rows) {
                result.set(Number(row.stateId), {
                    userId: Number(row.userId),
                    priority: row.priority,
                    updatedAt: row.updatedAt
                });
            }
        } catch (err: any) {
            console.warn('⚠️ [StagePriorities] No se pudieron cargar prioridades por etapa:', err?.message || err);
        }
        return result;
    }

    async setStagePriority(stateId: number, userId: number, rawPriority: unknown) {
        if (!AppDataSource.isInitialized) throw new Error('Base de datos no disponible');

        const priority = this.normalizeStagePriority(rawPriority);
        const stateRepo = AppDataSource.getRepository(DynamicSubmissionWorkflowState);
        const state = await stateRepo.findOne({ where: { id: stateId } });
        if (!state) {
            const err: any = new Error('Etapa de solicitud no encontrada.');
            err.statusCode = 404;
            throw err;
        }

        if (Number(state.assignedUserId) !== Number(userId)) {
            const err: any = new Error('Solo el usuario asignado a esta etapa puede establecer o modificar su prioridad.');
            err.statusCode = 403;
            throw err;
        }

        if (state.status !== 'Pending') {
            const err: any = new Error('Solo se puede establecer o modificar la prioridad mientras la etapa está pendiente.');
            err.statusCode = 400;
            throw err;
        }

        const prioRepo = AppDataSource.getRepository(DynamicStageUserPriority);
        const existing = await prioRepo.findOne({
            where: { stateId: state.id, userId }
        });

        if (priority === null) {
            if (existing) {
                await prioRepo.remove(existing);
            }
            return {
                success: true,
                stateId: state.id,
                submissionId: state.submissionId,
                priority: null
            };
        }

        if (existing) {
            existing.priority = priority;
            await prioRepo.save(existing);
        } else {
            const created = prioRepo.create({
                submissionId: state.submissionId,
                stateId: state.id,
                stageId: state.stageId || null,
                userId,
                priority
            });
            await prioRepo.save(created);
        }

        return {
            success: true,
            stateId: state.id,
            submissionId: state.submissionId,
            priority
        };
    }

    async setStageCustomStatus(
        stateId: number,
        userId: number,
        rawStatus: string | null | undefined
    ): Promise<{ success: boolean; stateId: number; submissionId: number; customStatus: string | null }> {
        if (!AppDataSource.isInitialized) throw new Error('Base de datos no disponible');

        const stateRepo = AppDataSource.getRepository(DynamicSubmissionWorkflowState);
        const state = await stateRepo.findOne({
            where: { id: Number(stateId) },
            relations: ['stage', 'submission']
        });

        if (!state) {
            const err: any = new Error('Tarea pendiente no encontrada.');
            err.statusCode = 404;
            throw err;
        }
        if (state.status !== 'Pending') {
            const err: any = new Error('Solo se puede actualizar el estado de una etapa en curso (pendiente).');
            err.statusCode = 400;
            throw err;
        }
        if (Number(state.assignedUserId) !== Number(userId)) {
            const err: any = new Error('Solo el responsable asignado a esta etapa puede cambiar su estado.');
            err.statusCode = 403;
            throw err;
        }

        const extCfg = this.parseStageExtendedConfig(state.stage);
        const configuredStatuses = extCfg.stageStatuses || [];

        const trimmed = rawStatus === null || rawStatus === undefined ? '' : String(rawStatus).trim();
        let canonicalStatus: string | null = null;

        if (trimmed) {
            if (configuredStatuses.length === 0) {
                const err: any = new Error('Esta etapa no tiene estados configurados.');
                err.statusCode = 400;
                throw err;
            }
            const matched = configuredStatuses.find(st => st.toLowerCase() === trimmed.toLowerCase());
            if (!matched) {
                const err: any = new Error('El estado seleccionado no está configurado para esta etapa.');
                err.statusCode = 400;
                throw err;
            }
            canonicalStatus = matched;
        }

        state.customStatus = canonicalStatus;
        await stateRepo.save(state);

        return {
            success: true,
            stateId: state.id,
            submissionId: state.submissionId,
            customStatus: state.customStatus
        };
    }

    private buildHistoryStages(
        currentSub: DynamicFormSubmission,
        parentSubmissions: DynamicFormSubmission[],
        allStatesToInclude: DynamicSubmissionWorkflowState[],
        allValuesToInclude: DynamicFormFieldValue[],
        allComments: any[],
        stagePrioritiesMap?: Map<number, { userId: number; priority: StagePriorityLevel; updatedAt: Date }>,
        viewerUserId?: number
    ) {
        const initialFormIds = this.getInitialFormIds(currentSub, parentSubmissions);
        const rootRequesterId = parentSubmissions.length > 0 ? parentSubmissions[0].requesterUserId : currentSub.requesterUserId;

        return allStatesToInclude.map((cState) => {
            let stageVals = allValuesToInclude.filter(v => v && v.field && v.workflowStateId === cState.id);
            const stageComments = allComments.filter(c => c.stateId === cState.id);
            const trimmedNotes = (cState.notes || '').trim();
            const hasDuplicateNoteInComments = trimmedNotes.length > 0 && stageComments.some(c => (c.comment || '').trim() === trimmedNotes);

            const priorStatesInSub = allStatesToInclude.filter(cs => cs.submissionId === cState.submissionId && cs.id < cState.id);
            const prevNonPendingInSub = [...priorStatesInSub].reverse().find(cs => cs.status !== 'Pending');
            const wasImmediatelyPrecededByRejection = prevNonPendingInSub?.status === 'Rejected';
            const hasPriorApprovedStageInSub = priorStatesInSub.some(
                cs => cs.status === 'Approved' && cs.stageId !== cState.stageId
            );

            const subRequesterId = (cState as any).submission?.requesterUserId || rootRequesterId;
            const isRequesterAction = !!(cState.actionedByUserId && subRequesterId && cState.actionedByUserId === subRequesterId);
            const isRequesterAssigned = !!(cState.assignedUserId && subRequesterId && cState.assignedUserId === subRequesterId);
            const hasExplicitCorrectionNote = !!(cState.notes && (
                cState.notes.toLowerCase().includes('corrección') ||
                cState.notes.toLowerCase().includes('corregid') ||
                cState.notes.toLowerCase().includes('corregir')
            ));

            const isCorrectionState = cState.status === 'Approved' && (
                wasImmediatelyPrecededByRejection || hasExplicitCorrectionNote
            );

            const isStage1InitialFormCorrection = isCorrectionState &&
                (!cState.stage || cState.stage.stepOrder === 1) &&
                !hasPriorApprovedStageInSub &&
                (isRequesterAction || isRequesterAssigned || hasExplicitCorrectionNote);

            // Initial request form values must ONLY appear in historyStages when Stage 1 rejected
            // the initial request and the requester re-submitted/corrected the initial form.
            if (!isStage1InitialFormCorrection) {
                stageVals = stageVals.filter(v => v.field && !initialFormIds.has(v.field.formId));
            }

            let resolvedForm: any = null;
            let resolvedFormId: number | null = null;

            if (isStage1InitialFormCorrection && stageVals.length > 0 && stageVals[0].field?.form) {
                const correctedFormId = stageVals[0].field.formId;
                if ((cState as any).submission?.form && (cState as any).submission.formId === correctedFormId) {
                    resolvedForm = (cState as any).submission.form;
                    resolvedFormId = correctedFormId;
                } else {
                    resolvedForm = stageVals[0].field.form;
                    resolvedFormId = correctedFormId;
                }
            } else if (cState.customFormToFill && !initialFormIds.has(cState.customFormIdToFill!)) {
                if (stageVals.length > 0 && stageVals[0].field?.form && stageVals[0].field.formId !== cState.customFormIdToFill) {
                    resolvedForm = stageVals[0].field.form;
                    resolvedFormId = stageVals[0].field.formId;
                } else {
                    resolvedForm = cState.customFormToFill;
                    resolvedFormId = cState.customFormIdToFill;
                }
            } else if (stageVals.length > 0 && stageVals[0].field?.form && cState.stage?.formToFill && stageVals[0].field.formId !== cState.stage.formIdToFill) {
                resolvedForm = stageVals[0].field.form;
                resolvedFormId = stageVals[0].field.formId;
            } else if (cState.stage?.formToFill && !initialFormIds.has(cState.stage.formIdToFill!)) {
                resolvedForm = cState.stage.formToFill;
                resolvedFormId = cState.stage.formIdToFill;
            } else if (stageVals.length > 0 && stageVals[0].field?.form) {
                const uniqueStageFormIds = new Set(stageVals.map(sv => sv.field?.formId).filter(Boolean));
                if (uniqueStageFormIds.size === 1) {
                    resolvedForm = stageVals[0].field.form;
                    resolvedFormId = stageVals[0].field.formId;
                }
            }

            const user = cState.actionedByUser || cState.assignedUser;

            let displayName = cState.stage ? cState.stage.name : 'Etapa';
            if (cState.status === 'Deleted') {
                displayName = `${displayName} - Eliminada por Administrador`;
            } else if (cState.status === 'Cancelled') {
                displayName = `${displayName} - Cancelada por el Solicitante`;
            } else if (isCorrectionState) {
                displayName = `${displayName} (Corrección)`;
            }

            if (cState.stage?.workflow && (!currentSub.workflowId || cState.stage.workflowId !== currentSub.workflowId)) {
                displayName = `${cState.stage.workflow.name}: ${displayName}`;
            } else if (cState.submissionId !== currentSub.id && (cState as any).submission?.form) {
                displayName = `${(cState as any).submission.form.name}: ${displayName}`;
            }

            const stateStatus = cState.status;

            let formName = resolvedForm ? resolvedForm.name : displayName;
            if (!resolvedForm && stageVals.length > 0) {
                const uniqueFormNames = Array.from(new Set(stageVals.map(sv => sv.field?.form?.name).filter(Boolean)));
                if (uniqueFormNames.length > 0) {
                    formName = uniqueFormNames.join(', ');
                }
            }

            const priorityRecord = stagePrioritiesMap?.get(Number(cState.id));
            const isOwnerPriority = !!(priorityRecord && Number(priorityRecord.userId) === Number(cState.assignedUserId));
            const canShowStagePriority = isOwnerPriority && (
                cState.status !== 'Pending' ||
                (viewerUserId !== undefined && Number(cState.assignedUserId) === Number(viewerUserId))
            );
            const stagePriority = canShowStagePriority ? priorityRecord!.priority : null;

            const stageExtCfg = this.parseStageExtendedConfig(cState.stage);
            const availableStageStatuses = stageExtCfg.stageStatuses || [];
            const canEditCustomStatus =
                cState.status === 'Pending' &&
                viewerUserId !== undefined &&
                Number(cState.assignedUserId) === Number(viewerUserId) &&
                availableStageStatuses.length > 0;

            return {
                stateId: cState.id,
                stageId: cState.stageId || cState.stage?.id || null,
                submissionId: cState.submissionId,
                consecutive: (cState as any).submission?.consecutive || null,
                isCurrentSubmission: cState.submissionId === currentSub.id,
                submissionFormName: (cState as any).submission?.form?.name || null,
                stageName: displayName,
                formName: formName,
                assignedUserId: cState.assignedUserId,
                actionedByUserName: user?.name || (cState.status === 'Deleted' ? 'Administrador' : (cState.status === 'Cancelled' ? 'Solicitante' : 'Sin Asignar')),
                actionedByUserEmail: user?.email || '',
                actionedAt: cState.updatedAt,
                status: stateStatus,
                customStatus: cState.customStatus || null,
                availableStageStatuses,
                canEditCustomStatus,
                priority: stagePriority,
                notes: hasDuplicateNoteInComments ? null : cState.notes,
                comments: stageComments,
                values: (() => {
                    if (stageVals.length === 0) {
                        return [];
                    }
                    if (resolvedForm && resolvedForm.fields) {
                        const sortedFields = [...resolvedForm.fields].sort((a: any, b: any) => (a.displayOrder || 0) - (b.displayOrder || 0));
                        const mappedVals = sortedFields.map((field: any) => {
                            let parsedMeta = field.metadata;
                            if (parsedMeta && typeof parsedMeta === 'string') {
                                try { parsedMeta = JSON.parse(parsedMeta); } catch(e) {}
                            }
                            if (field.type === 'section_header') {
                                return {
                                    label: field.label,
                                    value: '',
                                    fieldType: 'section_header',
                                    metadata: parsedMeta || {}
                                };
                            }
                            const valObj = stageVals.find(sv => sv.fieldId === field.id);
                            if (valObj) {
                                if (valObj.value !== undefined && valObj.value !== null && String(valObj.value).trim() !== '') {
                                    return {
                                        label: field.label,
                                        value: valObj.value,
                                        fieldType: field.type,
                                        metadata: parsedMeta || {}
                                    };
                                }
                                return null;
                            }
                            if (cState.status === 'Approved' || isCorrectionState) {
                                const fallbackVal = allValuesToInclude
                                    .filter(v => v && v.fieldId === field.id && (
                                        (isStage1InitialFormCorrection && !v.workflowStateId) ||
                                        (v.workflowStateId != null && v.workflowStateId <= cState.id)
                                    ))
                                    .sort((a, b) => b.id - a.id)[0];
                                if (fallbackVal && fallbackVal.value !== undefined && fallbackVal.value !== null && fallbackVal.value !== '') {
                                    return {
                                        label: field.label,
                                        value: fallbackVal.value,
                                        fieldType: field.type,
                                        metadata: parsedMeta || {}
                                    };
                                }
                            }
                            return null;
                        }).filter(Boolean);
                        const hasRealValues = mappedVals.some((mv: any) => mv.fieldType !== 'section_header' && mv.value !== undefined && mv.value !== null && String(mv.value).trim() !== '');
                        return hasRealValues ? mappedVals : [];
                    } else {
                        const formGroups = new Map<number, { formName: string; vals: typeof stageVals }>();
                        stageVals.forEach(sv => {
                            const fId = sv.field?.formId || 0;
                            const fName = sv.field?.form?.name || 'Formulario';
                            if (!formGroups.has(fId)) {
                                formGroups.set(fId, { formName: fName, vals: [] });
                            }
                            formGroups.get(fId)!.vals.push(sv);
                        });

                        const resultValues: any[] = [];
                        formGroups.forEach((grp) => {
                            resultValues.push({
                                label: grp.formName,
                                value: '',
                                fieldType: 'section_header',
                                metadata: {}
                            });
                            grp.vals.sort((a, b) => (a.field?.displayOrder || 0) - (b.field?.displayOrder || 0)).forEach(v => {
                                let parsedMeta = v.field?.metadata;
                                if (parsedMeta && typeof parsedMeta === 'string') {
                                    try { parsedMeta = JSON.parse(parsedMeta); } catch(e) {}
                                }
                                resultValues.push({
                                    label: v.field?.label || 'Campo',
                                    value: v.value,
                                    fieldType: v.field?.type || 'text',
                                    metadata: parsedMeta || {}
                                });
                            });
                        });

                        const hasRealValues = resultValues.some((rv: any) => rv.fieldType !== 'section_header' && rv.value !== undefined && rv.value !== null && String(rv.value).trim() !== '');
                        return hasRealValues ? resultValues : [];
                    }
                })()
            };
        });
    }

    private async loadStatesWithFormFields(treeIds: number[]): Promise<DynamicSubmissionWorkflowState[]> {
        if (treeIds.length === 0) return [];
        const stateRepo = AppDataSource.getRepository(DynamicSubmissionWorkflowState);
        const states = await stateRepo.find({
            where: { submissionId: In(treeIds) },
            relations: ['stage', 'stage.workflow', 'actionedByUser', 'assignedUser', 'stage.formToFill', 'customFormToFill', 'submission', 'submission.form'],
            order: { id: 'ASC' }
        });

        const formIds = new Set<number>();
        for (const st of states) {
            if (st.stage?.formToFill?.id) formIds.add(st.stage.formToFill.id);
            if (st.customFormToFill?.id) formIds.add(st.customFormToFill.id);
            if ((st as any).submission?.form?.id) formIds.add((st as any).submission.form.id);
        }

        if (formIds.size > 0) {
            const fieldRepo = AppDataSource.getRepository(DynamicFormField);
            const allFields = await fieldRepo.find({
                where: { formId: In(Array.from(formIds)) },
                order: { displayOrder: 'ASC' }
            });
            const fieldsByFormId = new Map<number, DynamicFormField[]>();
            for (const f of allFields) {
                const list = fieldsByFormId.get(f.formId) || [];
                list.push(f);
                fieldsByFormId.set(f.formId, list);
            }
            for (const st of states) {
                if (st.stage?.formToFill?.id) {
                    st.stage.formToFill.fields = fieldsByFormId.get(st.stage.formToFill.id) || [];
                }
                if (st.customFormToFill?.id) {
                    st.customFormToFill.fields = fieldsByFormId.get(st.customFormToFill.id) || [];
                }
                if ((st as any).submission?.form?.id) {
                    (st as any).submission.form.fields = fieldsByFormId.get((st as any).submission.form.id) || [];
                }
            }
        }

        return states;
    }

    async getSubmissionDetails(submissionId: number, viewerUserId?: number) {
        if (!AppDataSource.isInitialized) throw new Error('Base de datos no disponible');
        const subRepo = AppDataSource.getRepository(DynamicFormSubmission);
        const valRepo = AppDataSource.getRepository(DynamicFormFieldValue);
        const stateRepo = AppDataSource.getRepository(DynamicSubmissionWorkflowState);

        const sub = await subRepo.findOne({
            where: { id: submissionId },
            relations: ['form', 'currentStage', 'requesterUser']
        });
        if (!sub) throw new Error('Solicitud no encontrada');

        const treeIds = await this.getSubmissionTreeIds(submissionId);

        const allStatesToInclude = await this.loadStatesWithFormFields(treeIds);

        const allValuesToInclude = await valRepo.find({
            where: { submissionId: In(treeIds) },
            relations: ['field', 'field.form'],
            order: { id: 'ASC' }
        });

        const entryValues = allValuesToInclude.filter(v => v && v.field && v.field.formId === sub.formId && !v.workflowStateId);
        const stageValues = allValuesToInclude.filter(v => v && v.field && v.field.formId !== sub.formId);

        const wfId = sub.workflowId || (sub.currentStage ? sub.currentStage.workflowId : null) || (sub.form ? sub.form.workflowId : null);
        let nextStageQuery = AppDataSource.getRepository(DynamicWorkflowStage)
            .createQueryBuilder("stage")
            .where("stage.stepOrder > :stepOrder", { stepOrder: sub.currentStage?.stepOrder || 0 })
            .andWhere("stage.isDeleted = :isDeleted", { isDeleted: false });

        if (wfId) {
            nextStageQuery = nextStageQuery.andWhere("(stage.workflowId = :wfId OR (stage.workflowId IS NULL AND stage.formId = :formId))", { wfId, formId: sub.formId });
        } else {
            nextStageQuery = nextStageQuery.andWhere("stage.formId = :formId", { formId: sub.formId });
        }
        const nextStageTemp = sub.currentStage ? await nextStageQuery.orderBy("stage.stepOrder", "ASC").getOne() : null;
        const isFinalStage = !nextStageTemp;
        const allComments = await this.getSubmissionComments(treeIds);

        const parentSubmissions = await this.getAncestorSubmissions(sub.id);
        const stagePrioritiesMap = await this.loadStagePrioritiesMap(allStatesToInclude.map(s => s.id));
        const historyStages = this.buildHistoryStages(
            sub,
            parentSubmissions,
            allStatesToInclude,
            allValuesToInclude,
            allComments,
            stagePrioritiesMap,
            viewerUserId
        );
        const initialParentSubmissions = parentSubmissions.filter(p => p.form && (p.form.isInitialForm || p.form.isEntryForm || !p.parentSubmissionId));
        const parentSubIds = initialParentSubmissions.map(p => p.id);
        const parentValues: any[] = [];
        if (parentSubIds.length > 0) {
            const pVals = await valRepo.find({
                where: { submissionId: In(parentSubIds), workflowStateId: IsNull() },
                relations: ['field', 'field.form'],
                order: { id: 'ASC' }
            });
            const seenParentFieldIds = new Set<number>();
            for (const v of pVals) {
                if (v && v.field && (v.field.form?.isInitialForm || v.field.form?.isEntryForm) && !seenParentFieldIds.has(v.field.id)) {
                    seenParentFieldIds.add(v.field.id);
                    let parsedMeta = v.field.metadata;
                    if (parsedMeta && typeof parsedMeta === 'string') {
                        try { parsedMeta = JSON.parse(parsedMeta); } catch(e) {}
                    }
                    parentValues.push({
                        label: v.field.label,
                        value: v.value,
                        fieldType: v.field.type,
                        metadata: parsedMeta || {},
                        formName: v.field.form ? v.field.form.name : 'Inicial'
                    });
                }
            }
        }

        const uniqueEntryValues: any[] = [];
        const seenFieldIds = new Set<number>();
        for (const v of entryValues) {
            if (v && v.field && !seenFieldIds.has(v.field.id)) {
                seenFieldIds.add(v.field.id);
                uniqueEntryValues.push(v);
            }
        }

        const deletionState = allStatesToInclude.slice().reverse().find(s => s.status === 'Deleted');
        const cancellationState = allStatesToInclude.slice().reverse().find(s => s.status === 'Cancelled');
        const activePendingState = allStatesToInclude.slice().reverse().find(s => s.status === 'Pending');
        const rootSub = parentSubmissions.length > 0 ? parentSubmissions[0] : sub;
        const rootRequesterId = rootSub.requesterUserId || sub.requesterUserId;
        const rootRequesterUser = (rootSub as any).requesterUser || sub.requesterUser;
        const returnableStages = this.getReturnableStages(sub, allStatesToInclude);

        return {
            id: sub.id,
            formName: sub.form.name,
            createdAt: sub.createdAt,
            status: sub.status,
            consecutive: sub.consecutive,
            stageName: sub.status === 'Deleted' ? 'Eliminada' : (sub.status === 'Cancelled' ? 'Cancelada' : (sub.currentStage ? sub.currentStage.name : 'Completado')),
            customStatus: activePendingState?.customStatus || null,
            requesterUserId: sub.requesterUserId || rootRequesterId,
            requesterName: sub.requesterUser?.name || rootRequesterUser?.name || 'Usuario',
            requesterEmail: sub.requesterUser?.email || rootRequesterUser?.email || '',
            returnableStages,
            deletionReason: deletionState?.notes || null,
            deletedByUserName: deletionState?.actionedByUser?.name || null,
            deletedByUserEmail: deletionState?.actionedByUser?.email || null,
            deletedAt: deletionState?.updatedAt || null,
            cancellationReason: cancellationState?.notes || null,
            cancelledByUserName: cancellationState?.actionedByUser?.name || null,
            cancelledByUserEmail: cancellationState?.actionedByUser?.email || null,
            cancelledAt: cancellationState?.updatedAt || null,
            values: uniqueEntryValues.map(v => {
                 let parsedMeta = v.field.metadata;
                 if (parsedMeta && typeof parsedMeta === 'string') {
                     try { parsedMeta = JSON.parse(parsedMeta); } catch(e) {}
                 }
                 return {
                     label: v.field.label,
                     value: v.value,
                     fieldType: v.field.type,
                     metadata: parsedMeta || {}
                 };
             }),
            parentValues,
            stageValues: stageValues.map(v => {
                 let parsedMeta = v.field.metadata;
                 if (parsedMeta && typeof parsedMeta === 'string') {
                     try { parsedMeta = JSON.parse(parsedMeta); } catch(e) {}
                 }
                 return {
                     label: v.field.label,
                     value: v.value,
                     fieldType: v.field.type,
                     metadata: parsedMeta || {},
                     formName: v.field.form ? v.field.form.name : 'Etapa'
                 };
             }),
            historyStages,
            comments: allComments
        };
    }

    async getProductionRequestById(id: number) {
        if (!AppDataSource.isInitialized) throw new Error('Base de datos no disponible');
        const request = await AppDataSource.getRepository(ProductionRequest).findOne({
            where: { id },
            relations: [
                'customerData', 'audienceData', 'audienceData.gender', 'audienceData.ageRange',
                'audienceData.socioEconomicLevel', 'campaignDetail', 'campaignDetail.objective',
                'campaignDetail.campaignProducts', 'campaignDetail.campaignProducts.product',
                'productionInfo', 'productionInfo.formatType', 'productionInfo.rightsDuration',
                'assignedUser', 'materialRegisters', 'materialRegisters.creator'
            ]
        });
        if (!request) throw new Error('Production request not found');
        return request;
    }

    async createProductionRequest(data: ProductionRequestDTO, userId: number | undefined) {
        let { name, department, assignedUserId, deliveryDate, observations, status, stage, customerData, audienceData, campaignDetail, productionInfo, unitAssigned } = data;
        let userCreatorId: number | null = null;

        if (userId) {
            const currentUser = await AppDataSource.getRepository(User).findOne({ where: { id: userId } });
            if (currentUser) {
                userCreatorId = currentUser.id;
                const userTeams = await authService.getUserTeams(currentUser.id);
                if (department && userTeams.length > 0 && !userTeams.includes(department)) {
                    department = userTeams[0];
                }
            }
        }

        if (!name || !department) throw new Error('Missing required fields');

        let assignmentMethod = 'Manual';
        if (department && !assignedUserId) {
            const assignment = await performSmartAssignment(department);
            if (assignment) {
                assignedUserId = assignment.assignedUserId;
                assignmentMethod = 'Smart Workload Distribution';
            }
        }

        if (!AppDataSource.isInitialized) throw new Error('Base de datos no disponible');

        let finalStatus = status || stage || 'quotation';
        const tempRequest = new ProductionRequest();
        tempRequest.status = finalStatus === 'quotation' ? '' : 'quotation';
        tempRequest.department = department || '';
        tempRequest.assignedUserId = assignedUserId || null;
        tempRequest.userCreatorId = userCreatorId || null;

        const budgetValue = campaignDetail?.budget ? parseInt(String(campaignDetail.budget).replace(/[^0-9]/g, '')) : 0;
        if (finalStatus === 'quotation' && budgetValue > 0) tempRequest.status = 'quotation';

        const rulesResult = await workflowService.advanceStage(tempRequest, { budget: budgetValue });
        if (rulesResult.newStage) finalStatus = rulesResult.newStage;
        if (rulesResult.assignmentMethod !== 'Manual') {
            assignmentMethod = rulesResult.assignmentMethod;
            department = tempRequest.department || undefined;
            assignedUserId = tempRequest.assignedUserId || undefined;
        }

        if (campaignDetail && campaignDetail.budget !== undefined && campaignDetail.budget !== null) {
            campaignDetail.budget = String(campaignDetail.budget);
            campaignDetail.budget = String(campaignDetail.budget);
            campaignDetail.budget = String(campaignDetail.budget);
        }

        const isEmptyObject = (obj: Record<string, unknown> | undefined) => !obj || Object.values(obj).every(val => val === null || val === undefined || val === '' || val === false || (Array.isArray(val) && val.length === 0));

        const repo = AppDataSource.getRepository(ProductionRequest);
        const newRequest = repo.create({
            ...({
                name, requestDate: new Date(), department, userCreatorId, assignedUserId,
                deliveryDate: deliveryDate ? new Date(deliveryDate) : null, observations, status: finalStatus, unitAssigned,
                customerData: isEmptyObject(customerData) ? undefined : (customerData as unknown as CustomerData),
                audienceData: isEmptyObject(audienceData) ? undefined : (audienceData as unknown as AudienceData),
                campaignDetail: isEmptyObject(campaignDetail) ? undefined : (campaignDetail as unknown as CampaignDetail),
                productionInfo: isEmptyObject(productionInfo) ? undefined : (productionInfo as unknown as ProductionInfo)
            } as unknown as DeepPartial<ProductionRequest>)
        });

        const savedRequest = await repo.save(newRequest);

        if (userId) {
            await historyService.logChange(savedRequest.id, 'ProductionRequest', null, 'Created', userId, 'create');
            if (assignmentMethod !== 'Manual' && assignedUserId) {
                await historyService.logChange(savedRequest.id, 'AssignmentMethod', null, `${assignmentMethod}: Auto-assigned to user ID ${assignedUserId}`, userId, 'update');
            }
        }

        if (assignedUserId) {
            try {
                await notificationService.createNotification(assignedUserId, 'Nueva Solicitud Asignada', `Se te ha asignado la solicitud de producción: ${name}`, 'info');
            } catch (err) { console.error(err); }
        }

        return savedRequest;
    }

    async updateProductionRequest(id: number, data: ProductionRequestDTO, userId: number | undefined) {
        let { name, department, assignedUserId, deliveryDate, observations, status, stage, customerData, audienceData, campaignDetail, productionInfo, unitAssigned } = data;
        if (!name || !department) throw new Error('Missing required fields');
        if (!AppDataSource.isInitialized) throw new Error('Base de datos no disponible');

        const repo = AppDataSource.getRepository(ProductionRequest);
        const existingRequest = await repo.findOne({ where: { id }, relations: ['customerData', 'audienceData', 'campaignDetail', 'campaignDetail.campaignProducts', 'productionInfo'] });
        if (!existingRequest) throw new Error('Production request not found');

        let assignmentMethod = 'Manual';
        const departmentChanged = department && existingRequest.department !== department;
        if (departmentChanged || (department && !assignedUserId && !existingRequest.assignedUserId)) {
            const assignment = await performSmartAssignment(department);
            if (assignment) {
                assignedUserId = assignment.assignedUserId;
                assignmentMethod = 'Smart Workload Distribution';
            }
        }

        if (userId) {
            await historyService.logDifferences(existingRequest, { name, department, assignedUserId, deliveryDate: deliveryDate ? new Date(deliveryDate) : null, observations, status: status || stage || existingRequest.status }, userId);
        }

        existingRequest.name = name;
        existingRequest.department = department !== undefined ? department : existingRequest.department;
        existingRequest.assignedUserId = assignedUserId || null;
        existingRequest.deliveryDate = deliveryDate ? new Date(deliveryDate) : null;
        existingRequest.observations = observations || null;
        let oldAssignedUserId = existingRequest.assignedUserId;

        const targetStage = status || stage;
        if (targetStage === 'closed_won') {
            if (data.consecutive === undefined || data.consecutive === null || isNaN(Number(data.consecutive)) || Number(data.consecutive) <= 0) {
                throw new Error('Se requiere un consecutivo válido para avanzar a la etapa Cerrado Ganado.');
            }
        }

        if (targetStage && targetStage !== existingRequest.status) {
            const rulesResult = await workflowService.advanceStage(existingRequest, { ...data, targetStage, budget: campaignDetail?.budget ? parseInt(String(campaignDetail.budget).replace(/[^0-9]/g, '')) : undefined, saleClosed: targetStage === 'completed' ? false : true } as Record<string, unknown>);
            if (rulesResult.assignmentMethod !== 'Manual') assignmentMethod = rulesResult.assignmentMethod;
            assignedUserId = existingRequest.assignedUserId || undefined;
        }

        if (customerData) existingRequest.customerData = { ...existingRequest.customerData, ...(customerData as unknown as CustomerData) };
        if (audienceData) existingRequest.audienceData = { ...existingRequest.audienceData, ...(audienceData as unknown as AudienceData) };
        if (productionInfo) existingRequest.productionInfo = { ...existingRequest.productionInfo, ...(productionInfo as unknown as ProductionInfo) };
        if (unitAssigned !== undefined) existingRequest.unitAssigned = unitAssigned !== undefined ? String(unitAssigned) : (existingRequest.unitAssigned || null);
        if (data.consecutive !== undefined) existingRequest.consecutive = data.consecutive ? Number(data.consecutive) : null;
        if (campaignDetail) {
            if (campaignDetail.budget !== undefined && campaignDetail.budget !== null) campaignDetail.budget = String(campaignDetail.budget);
            existingRequest.campaignDetail = { ...existingRequest.campaignDetail, ...(campaignDetail as unknown as CampaignDetail), budget: campaignDetail.budget !== undefined && campaignDetail.budget !== null ? String(campaignDetail.budget) : existingRequest.campaignDetail?.budget } as unknown as CampaignDetail;
        }

        const updatedRequest = await repo.save(existingRequest);

        const verification = await repo.findOne({ where: { id: existingRequest.id } });
        if (!verification) {
            throw new Error('Error de verificación: La solicitud no se encontró tras el guardado.');
        }
        if (targetStage === 'closed_won' && (verification.status !== 'closed_won' || !verification.consecutive)) {
            throw new Error('Error de base de datos: El consecutivo o el estado no se guardaron correctamente.');
        }

        if (userId && assignmentMethod !== 'Manual' && assignedUserId) {
            await historyService.logChange(updatedRequest.id, 'AssignmentMethod', null, `${assignmentMethod}: Auto-assigned to user ID ${assignedUserId}`, userId, 'update');
        }

        if (assignedUserId && assignedUserId !== oldAssignedUserId) {
            try { await notificationService.createNotification(assignedUserId, 'Nueva Solicitud Asignada', `Se te ha asignado la solicitud de producción: ${existingRequest.name}`, 'info'); } catch (err) { console.error(err); }
        }

        return updatedRequest;
    }

    async updateProductionRequestPartial(id: number, data: Partial<ProductionRequestDTO>, userId: number | undefined) {
        if (!AppDataSource.isInitialized) throw new Error('Base de datos no disponible');
        const repo = AppDataSource.getRepository(ProductionRequest);
        const existingRequest = await repo.findOne({ where: { id }, relations: ['customerData', 'audienceData', 'campaignDetail', 'campaignDetail.campaignProducts', 'productionInfo'] });
        if (!existingRequest) throw new Error('Production request not found');

        let assignmentMethod = 'Manual';
        let assignedUserId = existingRequest.assignedUserId;
        let oldAssignedUserId = existingRequest.assignedUserId;

        const targetStage = data.status || data.stage;
        if (targetStage === 'closed_won') {
            if (data.consecutive === undefined || data.consecutive === null || isNaN(Number(data.consecutive)) || Number(data.consecutive) <= 0) {
                throw new Error('Se requiere un consecutivo válido para avanzar a la etapa Cerrado Ganado.');
            }
        }

        if (targetStage && targetStage !== existingRequest.status) {
            const rulesResult = await workflowService.advanceStage(existingRequest, { ...data, targetStage, budget: data.campaignDetail?.budget ? parseInt(String(data.campaignDetail.budget).replace(/[^0-9]/g, '')) : undefined, saleClosed: targetStage === 'completed' ? false : true });
            assignmentMethod = rulesResult.assignmentMethod;
            oldAssignedUserId = rulesResult.oldAssignedUserId;
            assignedUserId = existingRequest.assignedUserId;
        }

        if (data.department && data.department !== existingRequest.department && !data.assignedUserId) {
            const assignment = await performSmartAssignment(data.department);
            if (assignment) {
                assignedUserId = assignment.assignedUserId;
                assignmentMethod = 'Smart Workload Distribution';
            }
        } else if (data.assignedUserId !== undefined) {
            assignedUserId = data.assignedUserId;
        }

        if (data.name !== undefined) existingRequest.name = data.name;
        if (data.department !== undefined) existingRequest.department = data.department;
        existingRequest.assignedUserId = assignedUserId;
        if (data.deliveryDate !== undefined) existingRequest.deliveryDate = data.deliveryDate ? new Date(data.deliveryDate) : null;
        if (data.observations !== undefined) existingRequest.observations = data.observations || null;
        if (data.unitAssigned !== undefined) existingRequest.unitAssigned = data.unitAssigned ? String(data.unitAssigned) : null;
        if (data.consecutive !== undefined) existingRequest.consecutive = data.consecutive ? Number(data.consecutive) : null;

        if (data.customerData) existingRequest.customerData = { ...existingRequest.customerData, ...data.customerData } as unknown as CustomerData;
        if (data.audienceData) existingRequest.audienceData = { ...existingRequest.audienceData, ...data.audienceData } as unknown as AudienceData;
        if (data.productionInfo) existingRequest.productionInfo = { ...existingRequest.productionInfo, ...data.productionInfo } as unknown as ProductionInfo;
        if (data.campaignDetail) {
            if (data.campaignDetail.budget !== undefined && data.campaignDetail.budget !== null) data.campaignDetail.budget = String(data.campaignDetail.budget);
            existingRequest.campaignDetail = { ...existingRequest.campaignDetail, ...data.campaignDetail, budget: data.campaignDetail.budget ? String(data.campaignDetail.budget) : existingRequest.campaignDetail?.budget } as unknown as CampaignDetail;
        }

        const updatedRequest = await repo.save(existingRequest);

        const verification = await repo.findOne({ where: { id: existingRequest.id } });
        if (!verification) {
            throw new Error('Error de verificación: La solicitud no se encontró tras el guardado.');
        }
        if (targetStage === 'closed_won' && (verification.status !== 'closed_won' || !verification.consecutive)) {
            throw new Error('Error de base de datos: El consecutivo o el estado no se guardaron correctamente.');
        }

        if (userId) {
            await historyService.logDifferences(existingRequest, { ...data, assignedUserId: existingRequest.assignedUserId || undefined, department: existingRequest.department } as unknown as Partial<ProductionRequest>, userId);
            if (assignmentMethod !== 'Manual' && existingRequest.assignedUserId) {
                await historyService.logChange(updatedRequest.id, 'AssignmentMethod', null, `${assignmentMethod}: Auto-assigned to user ID ${existingRequest.assignedUserId}`, userId, 'update');
            }
        }

        if (existingRequest.assignedUserId && existingRequest.assignedUserId !== oldAssignedUserId) {
            try { await notificationService.createNotification(existingRequest.assignedUserId, 'Nueva Solicitud Asignada', `Se te ha asignado la solicitud de producción: ${existingRequest.name}`, 'info'); } catch (err) { console.error(err); }
        }

        return updatedRequest;
    }

    async updateStepCampaign(id: number, data: Partial<ProductionRequestDTO>, userId: number | undefined) {
        return this.updateProductionRequestPartial(id, data, userId);
    }

    async adminGetForms() {
        return dynamicFormService.adminGetForms();
    }

    async adminCreateForm(data: Partial<DynamicForm>) {
        return dynamicFormService.adminCreateForm(data);
    }

    async adminUpdateForm(id: number, data: Partial<DynamicForm>) {
        return dynamicFormService.adminUpdateForm(id, data);
    }

    async adminDeleteForm(id: number, physicalDelete: boolean = false) {
        return dynamicFormService.adminDeleteForm(id, physicalDelete);
    }

    async adminSaveFields(formId: number, fields: Partial<DynamicFormField>[]) {
        return dynamicFormService.adminSaveFields(formId, fields);
}

    async adminGetWorkflows() {
        if (!AppDataSource.isInitialized) throw new Error('Base de datos no disponible');
        return await AppDataSource.getRepository(DynamicWorkflow).find({
            where: { isActive: true },
            order: { name: 'ASC' }
        });
    }

    async adminCreateWorkflow(data: Partial<DynamicWorkflow>) {
        if (!AppDataSource.isInitialized) throw new Error('Base de datos no disponible');
        const repo = AppDataSource.getRepository(DynamicWorkflow);
        const wf = repo.create({
            name: data.name,
            description: data.description,
            isActive: data.isActive ?? true
        });
        return await repo.save(wf);
    }

    /**
     * Bloquea y cierra todas las solicitudes en curso asociadas a un flujo de trabajo
     * cuando dicho flujo es modificado, desactivado o eliminado.
     */
    async blockActiveSubmissionsForWorkflow(manager: any, workflowId: number, reason: string): Promise<number> {
        const subRepo = manager.getRepository(DynamicFormSubmission);
        const stageRepo = manager.getRepository(DynamicWorkflowStage);
        const stateRepo = manager.getRepository(DynamicSubmissionWorkflowState);

        // 1. Obtener todas las etapas que pertenecen a este flujo
        const stages = await stageRepo.find({
            where: { workflowId },
            select: ['id']
        });
        const stageIds = stages.map((s: any) => s.id);

        // 2. Buscar submissions activas directamente asociadas a este workflow o a sus etapas
        const query = subRepo.createQueryBuilder("sub")
            .where("sub.status IN (:...statuses)", { statuses: ['In Progress', 'Pending', 'Rejected'] });

        if (stageIds.length > 0) {
            query.andWhere("(sub.workflowId = :workflowId OR sub.currentStageId IN (:...stageIds))", { workflowId, stageIds });
        } else {
            query.andWhere("sub.workflowId = :workflowId", { workflowId });
        }

        const directSubs = await query.getMany();

        // 3. Buscar submissions que tengan estados pendientes en alguna etapa de este flujo
        let stateSubs: DynamicFormSubmission[] = [];
        if (stageIds.length > 0) {
            const pendingStates = await stateRepo.find({
                where: { stageId: In(stageIds), status: 'Pending' },
                relations: ['submission']
            });
            stateSubs = pendingStates.map((ps: any) => ps.submission).filter((s: any) => s && ['In Progress', 'Pending', 'Rejected'].includes(s.status));
        }

        const candidateSubs = [...directSubs, ...stateSubs];
        const uniqueSubMap = new Map<number, DynamicFormSubmission>();
        candidateSubs.forEach(s => uniqueSubMap.set(s.id, s));

        if (uniqueSubMap.size === 0) {
            return 0;
        }

        // 4. Obtener árbol genealógico completo (padre e hijos) de las solicitudes afectadas
        const allTreeSubIds = new Set<number>();
        for (const sub of uniqueSubMap.values()) {
            const tree = await this.getSubmissionTreeIds(sub.id);
            tree.forEach(tid => allTreeSubIds.add(tid));
        }

        const allSubsToBlock = await subRepo.find({
            where: {
                id: In(Array.from(allTreeSubIds)),
                status: In(['In Progress', 'Pending', 'Rejected'])
            },
            relations: ['form']
        });

        if (allSubsToBlock.length === 0) {
            return 0;
        }

        // 5. Bloquear cada submission y sus estados pendientes
        for (const subToBlock of allSubsToBlock) {
            subToBlock.status = 'Blocked';
            subToBlock.currentStageId = null;
            await subRepo.save(subToBlock);

            const pendingStatesToBlock = await stateRepo.find({
                where: { submissionId: subToBlock.id, status: 'Pending' }
            });

            for (const pState of pendingStatesToBlock) {
                pState.status = 'Blocked';
                pState.notes = reason;
                await stateRepo.save(pState);

                try {
                    await notificationService.createNotification(
                        pState.assignedUserId,
                        'Solicitud Bloqueada',
                        `La solicitud #${subToBlock.id} de "${subToBlock.form?.name || 'Formulario'}" ha sido bloqueada porque el flujo de trabajo original fue modificado o eliminado. Debe iniciar una solicitud nueva.`,
                        'warning',
                        subToBlock.id
                    );
                } catch (e) {}
            }

            try {
                await notificationService.createNotification(
                    subToBlock.requesterUserId,
                    'Solicitud Bloqueada',
                    `Tu solicitud #${subToBlock.id} de "${subToBlock.form?.name || 'Formulario'}" ha sido bloqueada porque el flujo de trabajo original fue modificado o eliminado. Debe iniciar una solicitud nueva.`,
                    'warning',
                    subToBlock.id
                );
            } catch (e) {}
        }

        return allSubsToBlock.length;
    }

    async deleteSubmission(submissionId: number, adminUserId: number, notes: string): Promise<void> {
        if (!AppDataSource.isInitialized) throw new Error('Base de datos no disponible');
        await AppDataSource.transaction(async (manager) => {
            const subRepo = manager.getRepository(DynamicFormSubmission);
            const stateRepo = manager.getRepository(DynamicSubmissionWorkflowState);
            const userRepo = manager.getRepository(User);
            const stageRepo = manager.getRepository(DynamicWorkflowStage);

            const adminUser = await userRepo.findOne({ where: { id: adminUserId } });
            if (!adminUser) throw new Error('Usuario administrador no encontrado');

            const treeIds = await this.getSubmissionTreeIds(submissionId);
            if (!treeIds || treeIds.length === 0) throw new Error('Solicitud no encontrada');

            const submissions = await subRepo.find({
                where: { id: In(treeIds) },
                relations: ['currentStage', 'form', 'requesterUser']
            });

            if (submissions.length === 0) throw new Error('Solicitud no encontrada');

            const mainSub = submissions.find(s => s.id === submissionId) || submissions[0];
            const originalStageId = mainSub.currentStageId;

            // 1. Marcar todas las solicitudes del árbol como 'Deleted'
            for (const sub of submissions) {
                sub.status = 'Deleted';
                sub.currentStageId = null;
                await subRepo.save(sub);
            }

            // 2. Cerrar/Cancelar estados pendientes con motivo y usuario admin
            const pendingStates = await stateRepo.find({
                where: { submissionId: In(treeIds), status: 'Pending' }
            });

            for (const pState of pendingStates) {
                pState.status = 'Deleted';
                pState.actionedByUserId = adminUserId;
                pState.notes = notes;
                await stateRepo.save(pState);
            }

            // 3. Registrar el estado 'Deleted' en la solicitud principal para el historial
            const alreadyHasDeletedState = pendingStates.some(p => p.submissionId === mainSub.id);

            if (!alreadyHasDeletedState) {
                let stageId = originalStageId;
                if (!stageId) {
                    const lastState = await stateRepo.findOne({
                        where: { submissionId: mainSub.id },
                        order: { id: 'DESC' }
                    });
                    stageId = lastState?.stageId || null;
                }
                if (!stageId && mainSub.workflowId) {
                    const firstStage = await stageRepo.findOne({
                        where: { workflowId: mainSub.workflowId, isDeleted: false },
                        order: { stepOrder: 'ASC' }
                    });
                    stageId = firstStage?.id || null;
                }
                if (!stageId && mainSub.formId) {
                    const formStage = await stageRepo.findOne({
                        where: { formId: mainSub.formId, isDeleted: false },
                        order: { stepOrder: 'ASC' }
                    });
                    stageId = formStage?.id || null;
                }

                if (stageId) {
                    const deleteState = stateRepo.create({
                        submissionId: mainSub.id,
                        stageId: stageId,
                        assignedUserId: adminUserId,
                        actionedByUserId: adminUserId,
                        status: 'Deleted',
                        notes: notes
                    });
                    await stateRepo.save(deleteState);
                }
            }

            // 4. Notificar al solicitante
            try {
                if (mainSub.requesterUserId && mainSub.requesterUserId !== adminUserId) {
                    await notificationService.createNotification(
                        mainSub.requesterUserId,
                        'Solicitud Eliminada',
                        `El administrador ${adminUser.name} ha eliminado la solicitud #${mainSub.id} ("${mainSub.form?.name || 'Solicitud'}"). Motivo: ${notes}`,
                        'warning'
                    );
                }
            } catch (e) {}
        });
    }

    async adminUpdateWorkflow(id: number, data: Partial<DynamicWorkflow>) {
        if (!AppDataSource.isInitialized) throw new Error('Base de datos no disponible');
        const repo = AppDataSource.getRepository(DynamicWorkflow);
        const wf = await repo.findOne({ where: { id } });
        if (!wf) throw new Error('Flujo de trabajo no encontrado');
        if (data.name !== undefined) wf.name = data.name;
        if (data.description !== undefined) wf.description = data.description;
        if (data.isActive !== undefined) wf.isActive = data.isActive;
        const saved = await repo.save(wf);

        if (data.isActive === false) {
            await AppDataSource.transaction(async (manager) => {
                await this.blockActiveSubmissionsForWorkflow(
                    manager,
                    id,
                    'Solicitud bloqueada: El flujo de trabajo original fue desactivado mientras la solicitud estaba en proceso. Debe iniciar una solicitud nueva.'
                );
            });
        }
        return saved;
    }

    async adminDeleteWorkflow(id: number) {
        if (!AppDataSource.isInitialized) throw new Error('Base de datos no disponible');
        return await AppDataSource.transaction(async (manager) => {
            const repo = manager.getRepository(DynamicWorkflow);
            const wf = await repo.findOne({ where: { id } });
            if (!wf) throw new Error('Flujo de trabajo no encontrado');

            // 1. Bloquear y cerrar solicitudes en curso que dependían de este flujo
            await this.blockActiveSubmissionsForWorkflow(
                manager,
                id,
                'Solicitud bloqueada: El flujo de trabajo original fue eliminado mientras la solicitud estaba en proceso. Debe iniciar una solicitud nueva.'
            );

            // 2. Limpiar columna directa en DynamicForms
            await manager.getRepository(DynamicForm).update({ workflowId: id }, { workflowId: null });

            // 3. Limpiar referencias en metadatos de formularios (teamWorkflows y closingConfig)
            const formRepo = manager.getRepository(DynamicForm);
            const forms = await formRepo.find();
            for (const f of forms) {
                if (!f.metadata) continue;
                try {
                    let meta = typeof f.metadata === 'object' ? f.metadata : JSON.parse(f.metadata);
                    let changed = false;
                    if (meta.teamWorkflows && typeof meta.teamWorkflows === 'object') {
                        for (const [tKey, wfVal] of Object.entries(meta.teamWorkflows)) {
                            if (Number(wfVal) === id) {
                                delete meta.teamWorkflows[tKey];
                                changed = true;
                            }
                        }
                    }
                    if (meta.closingConfig && (Number(meta.closingConfig.closingWorkflowId) === id || Number(meta.closingConfig.workflowId) === id)) {
                        meta.closingConfig.closingWorkflowId = null;
                        meta.closingConfig.workflowId = null;
                        changed = true;
                    }
                    if (changed) {
                        f.metadata = JSON.stringify(meta);
                        await formRepo.save(f);
                    }
                } catch(e) {}
            }

            // 4. Desactivar flujo
            await repo.update({ id }, { isActive: false });
            return { id, deleted: true };
        });
    }

    private normalizeStageStatuses(raw: any): string[] {
        if (!Array.isArray(raw)) return [];
        const seen = new Set<string>();
        const result: string[] = [];
        for (const item of raw) {
            const label = (typeof item === 'string' ? item : String(item ?? '')).trim().slice(0, 150);
            if (!label) continue;
            const key = label.toLowerCase();
            if (!seen.has(key)) {
                seen.add(key);
                result.push(label);
            }
        }
        return result;
    }

    private parseStageExtendedConfig(stage: any): {
        nextStageAssigneeOptions: any[];
        commentAllowedFormats: string;
        commentMaxFileSizeMB: number | null;
        stageStatuses: string[];
    } {
        let nextStageAssigneeOptions: any[] = [];
        let commentAllowedFormats = '';
        let commentMaxFileSizeMB: number | null = null;
        let stageStatuses: string[] = [];

        if (stage?.nextStageAssigneeOptions) {
            try {
                const parsed = typeof stage.nextStageAssigneeOptions === 'string'
                    ? JSON.parse(stage.nextStageAssigneeOptions)
                    : stage.nextStageAssigneeOptions;
                if (Array.isArray(parsed)) {
                    nextStageAssigneeOptions = parsed;
                } else if (parsed && typeof parsed === 'object') {
                    if (Array.isArray(parsed.options)) {
                        nextStageAssigneeOptions = parsed.options;
                    }
                    if (typeof parsed.commentAllowedFormats === 'string') {
                        commentAllowedFormats = parsed.commentAllowedFormats.trim();
                    }
                    if (parsed.commentMaxFileSizeMB !== undefined && parsed.commentMaxFileSizeMB !== null && Number(parsed.commentMaxFileSizeMB) > 0) {
                        commentMaxFileSizeMB = Number(parsed.commentMaxFileSizeMB);
                    }
                    if (Array.isArray(parsed.stageStatuses)) {
                        stageStatuses = this.normalizeStageStatuses(parsed.stageStatuses);
                    }
                }
            } catch (e) {}
        }

        if (typeof stage?.commentAllowedFormats === 'string') {
            commentAllowedFormats = stage.commentAllowedFormats.trim();
        }
        if (stage?.commentMaxFileSizeMB !== undefined && stage?.commentMaxFileSizeMB !== null && Number(stage.commentMaxFileSizeMB) > 0) {
            commentMaxFileSizeMB = Number(stage.commentMaxFileSizeMB);
        }
        if (Array.isArray(stage?.stageStatuses)) {
            stageStatuses = this.normalizeStageStatuses(stage.stageStatuses);
        }

        return {
            nextStageAssigneeOptions,
            commentAllowedFormats,
            commentMaxFileSizeMB,
            stageStatuses
        };
    }

    private serializeStageExtendedConfig(stageInput: any): string | null {
        const ext = this.parseStageExtendedConfig(stageInput);
        const options = ext.nextStageAssigneeOptions || [];
        const commentAllowedFormats = ext.commentAllowedFormats || '';
        const commentMaxFileSizeMB = ext.commentMaxFileSizeMB;
        const stageStatuses = ext.stageStatuses || [];

        if (options.length === 0 && !commentAllowedFormats && commentMaxFileSizeMB === null && stageStatuses.length === 0) {
            return null;
        }

        if (!commentAllowedFormats && commentMaxFileSizeMB === null && stageStatuses.length === 0) {
            return JSON.stringify(options);
        }

        return JSON.stringify({
            options,
            commentAllowedFormats,
            commentMaxFileSizeMB,
            stageStatuses
        });
    }

    async adminGetWorkflowStages(workflowId: number) {
        if (!AppDataSource.isInitialized) throw new Error('Base de datos no disponible');
        const stages = await AppDataSource.getRepository(DynamicWorkflowStage).find({
            where: [
                { workflowId, isDeleted: false }
            ],
            relations: ['assigneeUser', 'assigneeTeam', 'assigneeSubteam', 'formToFill', 'rejectionTargetUser', 'rejectionTargetTeam'],
            order: { stepOrder: 'ASC' }
        });
        return stages.map(s => {
            let parsedIds: any = [];
            if (s.assigneeUserIds) {
                try {
                    parsedIds = JSON.parse(s.assigneeUserIds);
                } catch(e) {}
            }
            const extCfg = this.parseStageExtendedConfig(s);
            const isMultiForms = (parsedIds && !Array.isArray(parsedIds) && parsedIds.multiFormsConfig && parsedIds.multiFormsConfig.length > 0)
                || (Array.isArray(parsedIds) && parsedIds.length > 0 && (parsedIds[0].sourceFormId !== undefined || parsedIds[0].targetFormIdToFill !== undefined || parsedIds[0].targetSubflowFormId !== undefined || parsedIds[0].targetSubflowWorkflowId !== undefined));
            return {
                ...s,
                formIdToFill: isMultiForms ? -1 : s.formIdToFill,
                assigneeUserIds: parsedIds,
                allowChooseNextStageAssignee: !!s.allowChooseNextStageAssignee,
                nextStageAssigneeOptions: extCfg.nextStageAssigneeOptions,
                commentAllowedFormats: extCfg.commentAllowedFormats,
                commentMaxFileSizeMB: extCfg.commentMaxFileSizeMB,
                stageStatuses: extCfg.stageStatuses
            };
        });
    }

    async adminSaveWorkflowStages(workflowId: number, stages: Partial<DynamicWorkflowStage>[]) {
        if (!AppDataSource.isInitialized) throw new Error('Base de datos no disponible');
        return await AppDataSource.transaction(async (manager) => {
            const stageRepo = manager.getRepository(DynamicWorkflowStage);

            const existingStages = await stageRepo.find({
                where: { workflowId }
            });
            const inputIds = stages.map(s => s.id).filter(id => !!id) as number[];

            const stagesToDelete = existingStages.filter(es => !inputIds.includes(es.id));
            if (stagesToDelete.length > 0) {
                for (const es of stagesToDelete) {
                    es.isDeleted = true;
                    await stageRepo.save(es);
                }
            }

            const savedStages = [];
            for (let i = 0; i < stages.length; i++) {
                const s = stages[i];
                let stageEntity = existingStages.find(es => es.id === s.id);
                const dbFormIdToFill = (s.formIdToFill && s.formIdToFill > 0) ? s.formIdToFill : null;

                if (!stageEntity) {
                    stageEntity = stageRepo.create({
                        workflowId,
                        formId: null,
                        isDeleted: false,
                        name: s.name || `Etapa ${i + 1}`,
                        description: s.description,
                        stepOrder: s.stepOrder ?? (i + 1),
                        assigneeType: s.assigneeType || 'specific_user',
                        assigneeUserId: s.assigneeUserId || null,
                        assigneeTeamId: s.assigneeTeamId || null,
                        assigneeSubteamId: s.assigneeSubteamId || null,
                        formIdToFill: dbFormIdToFill,
                        rejectionTargetType: s.rejectionTargetType || 'previous_sender',
                        rejectionTargetUserId: s.rejectionTargetUserId || null,
                        rejectionTargetTeamId: s.rejectionTargetTeamId || null,
                        requireCommentOnApprove: !!s.requireCommentOnApprove,
                        excludeTeamLeader: !!s.excludeTeamLeader,
                        assigneeUserIds: s.assigneeUserIds ? (typeof s.assigneeUserIds === 'string' ? s.assigneeUserIds : JSON.stringify(s.assigneeUserIds)) : null,
                        allowChooseNextStageAssignee: !!s.allowChooseNextStageAssignee,
                        nextStageAssigneeOptions: this.serializeStageExtendedConfig(s)
                    });
                } else {
                    stageEntity.isDeleted = false;
                    stageEntity.workflowId = workflowId;
                    stageEntity.formId = null;
                    if (s.name !== undefined) stageEntity.name = s.name;
                    if (s.description !== undefined) stageEntity.description = s.description;
                    if (s.stepOrder !== undefined) stageEntity.stepOrder = s.stepOrder;
                    if (s.assigneeType !== undefined) stageEntity.assigneeType = s.assigneeType;
                    if (s.assigneeUserId !== undefined) stageEntity.assigneeUserId = s.assigneeUserId;
                    if (s.assigneeTeamId !== undefined) stageEntity.assigneeTeamId = s.assigneeTeamId;
                    if (s.assigneeSubteamId !== undefined) stageEntity.assigneeSubteamId = s.assigneeSubteamId;
                    if (s.formIdToFill !== undefined) stageEntity.formIdToFill = dbFormIdToFill;
                    if (s.rejectionTargetType !== undefined) stageEntity.rejectionTargetType = s.rejectionTargetType;
                    if (s.rejectionTargetUserId !== undefined) stageEntity.rejectionTargetUserId = s.rejectionTargetUserId;
                    if (s.rejectionTargetTeamId !== undefined) stageEntity.rejectionTargetTeamId = s.rejectionTargetTeamId;
                    if (s.requireCommentOnApprove !== undefined) stageEntity.requireCommentOnApprove = s.requireCommentOnApprove;
                    if (s.excludeTeamLeader !== undefined) stageEntity.excludeTeamLeader = !!s.excludeTeamLeader;
                    if (s.assigneeUserIds !== undefined) {
                        stageEntity.assigneeUserIds = s.assigneeUserIds ? (typeof s.assigneeUserIds === 'string' ? s.assigneeUserIds : JSON.stringify(s.assigneeUserIds)) : null;
                    }
                    if (s.allowChooseNextStageAssignee !== undefined) stageEntity.allowChooseNextStageAssignee = !!s.allowChooseNextStageAssignee;
                    if (s.nextStageAssigneeOptions !== undefined || (s as any).commentAllowedFormats !== undefined || (s as any).commentMaxFileSizeMB !== undefined || (s as any).stageStatuses !== undefined) {
                        stageEntity.nextStageAssigneeOptions = this.serializeStageExtendedConfig(s);
                    }
                }

                savedStages.push(await stageRepo.save(stageEntity));
            }

            const activeExistingStages = existingStages.filter(es => !es.isDeleted);
            let hasStructuralChanges = false;

            if (activeExistingStages.length !== stages.length) {
                hasStructuralChanges = true;
            } else {
                const parseSafe = (val: any) => {
                    if (!val) return null;
                    if (typeof val === 'string') {
                        try { return JSON.parse(val); } catch (e) { return val; }
                    }
                    return val;
                };

                for (let i = 0; i < stages.length; i++) {
                    const inc = stages[i];
                    if (!inc.id) {
                        hasStructuralChanges = true;
                        break;
                    }
                    const ext = activeExistingStages.find(e => e.id === inc.id);
                    if (!ext) {
                        hasStructuralChanges = true;
                        break;
                    }
                    if ((inc.name || '').trim() !== (ext.name || '').trim() ||
                        (inc.description || '').trim() !== (ext.description || '').trim() ||
                        (inc.stepOrder ?? (i + 1)) !== ext.stepOrder ||
                        inc.assigneeType !== ext.assigneeType ||
                        (inc.assigneeUserId || null) !== (ext.assigneeUserId || null) ||
                        (inc.assigneeTeamId || null) !== (ext.assigneeTeamId || null) ||
                        (inc.assigneeSubteamId || null) !== (ext.assigneeSubteamId || null) ||
                        ((inc.formIdToFill && inc.formIdToFill > 0) ? inc.formIdToFill : null) !== ((ext.formIdToFill && ext.formIdToFill > 0) ? ext.formIdToFill : null) ||
                        (inc.rejectionTargetType || 'previous_sender') !== (ext.rejectionTargetType || 'previous_sender') ||
                        (inc.rejectionTargetUserId || null) !== (ext.rejectionTargetUserId || null) ||
                        (inc.rejectionTargetTeamId || null) !== (ext.rejectionTargetTeamId || null) ||
                        !!inc.requireCommentOnApprove !== !!ext.requireCommentOnApprove ||
                        !!inc.excludeTeamLeader !== !!ext.excludeTeamLeader ||
                        !!inc.allowChooseNextStageAssignee !== !!ext.allowChooseNextStageAssignee) {
                        hasStructuralChanges = true;
                        break;
                    }

                    const incNextOpts = this.parseStageExtendedConfig(inc).nextStageAssigneeOptions;
                    const extNextOpts = this.parseStageExtendedConfig(ext).nextStageAssigneeOptions;
                    if (JSON.stringify(incNextOpts) !== JSON.stringify(extNextOpts)) {
                        hasStructuralChanges = true;
                        break;
                    }

                    const incUserIds = parseSafe(inc.assigneeUserIds);
                    const extUserIds = parseSafe(ext.assigneeUserIds);
                    if (JSON.stringify(incUserIds) !== JSON.stringify(extUserIds)) {
                        hasStructuralChanges = true;
                        break;
                    }
                }
            }

            // Solo bloquear solicitudes en curso si hubo cambios estructurales en el flujo de trabajo
            if (hasStructuralChanges) {
                console.log(`⚠️ [Workflow Stages] Se detectaron modificaciones estructurales en el flujo ${workflowId}. Bloqueando solicitudes activas.`);
                await this.blockActiveSubmissionsForWorkflow(
                    manager,
                    workflowId,
                    'Solicitud bloqueada: El flujo de trabajo original fue modificado mientras la solicitud estaba en proceso. Debe iniciar una solicitud nueva.'
                );
            } else {
                console.log(`ℹ️ [Workflow Stages] No hay cambios estructurales en el flujo ${workflowId}. No se bloquea ninguna solicitud.`);
            }
        });

        return await this.adminGetWorkflowStages(workflowId);
    }

    async adminGetStages(formId: number) {
        return this.adminGetWorkflowStages(formId);
    }

    async adminSaveStages(formId: number, stages: Partial<DynamicWorkflowStage>[]) {
        return this.adminSaveWorkflowStages(formId, stages);
    }

    async getPendingApprovals(userId: number, options?: {
        page?: number;
        limit?: number;
        search?: string;
        forms?: string[];
        status?: string[];
        priorities?: string[];
        dateFrom?: string;
        dateTo?: string;
        requester?: string;
        allUsers?: boolean;
    }) {
        if (!AppDataSource.isInitialized) throw new Error('Base de datos no disponible');
        const stateRepo = AppDataSource.getRepository(DynamicSubmissionWorkflowState);
        const subRepo = AppDataSource.getRepository(DynamicFormSubmission);
        const topology = await this.buildSubmissionTopology();

        let whereCondition: any = { status: 'Pending' };
        if (!options?.allUsers) {
            whereCondition.assignedUserId = userId;
        }

        let states = await stateRepo.find({
            where: whereCondition,
            relations: ['submission', 'submission.form', 'stage', 'stage.formToFill', 'customFormToFill', 'submission.requesterUser', 'assignedUser'],
            order: { createdAt: 'DESC' }
        });

        states = states.filter(s => s.submission && (s.submission.status === 'In Progress' || s.submission.status === 'Rejected'));

        // Preload ancestor/tree submissions for accurate filtering across parent/child requests
        const stateFlowIds = new Set<number>();
        for (const s of states) {
            if (s.submissionId) {
                topology.getFlowTreeIds(s.submissionId).forEach(id => stateFlowIds.add(id));
            }
        }
        const treeSubs = stateFlowIds.size > 0
            ? await subRepo.find({
                  where: { id: In(Array.from(stateFlowIds)) },
                  relations: ['form', 'requesterUser']
              })
            : [];
        const treeSubMap = new Map<number, DynamicFormSubmission>();
        treeSubs.forEach(ts => treeSubMap.set(ts.id, ts));

        // 1. Filtro de Formularios (incluyendo formularios del árbol de la solicitud)
        if (options?.forms && options.forms.length > 0) {
            const formSet = new Set(options.forms.map(f => f.toLowerCase().trim()));
            states = states.filter(s => {
                if (s.submission?.form?.name && formSet.has(s.submission.form.name.toLowerCase().trim())) return true;
                if (s.stage?.formToFill?.name && formSet.has(s.stage.formToFill.name.toLowerCase().trim())) return true;
                if (s.customFormToFill?.name && formSet.has(s.customFormToFill.name.toLowerCase().trim())) return true;
                const treeIds = topology.getFlowTreeIds(s.submissionId);
                for (const tId of treeIds) {
                    const tSub = treeSubMap.get(tId);
                    if (tSub?.form?.name && formSet.has(tSub.form.name.toLowerCase().trim())) return true;
                }
                return false;
            });
        }

        // 2. Filtro de Estado
        if (options?.status && options.status.length > 0) {
            const statuses = options.status.map(st => st.toLowerCase().trim());
            states = states.filter(s => {
                const subSt = (s.submission?.status || '').toLowerCase();
                return statuses.some(st => {
                    if (st === 'pending_me') return true;
                    if (st === 'completed' || st === 'deleted' || st === 'blocked') return false;
                    if (st === 'in_progress') return subSt === 'in progress' || subSt === 'in_progress';
                    if (st === 'rejected') return subSt === 'rejected';
                    return subSt === st;
                });
            });
        }

        // 3. Filtro de Solicitante (incluyendo solicitante de la solicitud raíz padre)
        if (options?.requester && options.requester.trim()) {
            const reqQ = options.requester.toLowerCase().trim();
            states = states.filter(s => {
                const rootId = topology.getRootId(s.submissionId);
                const rootSub = treeSubMap.get(rootId);
                const effectiveReq = s.submission?.requesterUser || rootSub?.requesterUser;
                const name = (effectiveReq?.name || '').toLowerCase();
                const email = (effectiveReq?.email || '').toLowerCase();
                return name.includes(reqQ) || email.includes(reqQ);
            });
        }

        // 4. Filtro de Fechas
        if (options?.dateFrom) {
            const from = new Date(options.dateFrom);
            if (!isNaN(from.getTime())) {
                from.setHours(0, 0, 0, 0);
                states = states.filter(s => new Date(s.createdAt) >= from || (s.submission?.createdAt && new Date(s.submission.createdAt) >= from));
            }
        }
        if (options?.dateTo) {
            const to = new Date(options.dateTo);
            if (!isNaN(to.getTime())) {
                to.setHours(23, 59, 59, 999);
                states = states.filter(s => new Date(s.createdAt) <= to || (s.submission?.createdAt && new Date(s.submission.createdAt) <= to));
            }
        }

        // 5. Búsqueda Global (ID, consecutivo, nombre formulario, etapa, solicitante, responsable y campos del árbol de la solicitud)
        if (options?.search && options.search.trim()) {
            const cleanQ = options.search.toLowerCase().trim();
            const isHashId = cleanQ.startsWith('#');
            const searchNum = isHashId ? cleanQ.replace('#', '').trim() : cleanQ;

            const allTreeIdsForStates = new Set<number>();
            for (const s of states) {
                if (s.submissionId) {
                    topology.getFlowTreeIds(s.submissionId).forEach(id => allTreeIdsForStates.add(id));
                }
            }
            const treeIdArray = Array.from(allTreeIdsForStates);

            const subIdsWithMatchingValues = new Set<number>();
            if (treeIdArray.length > 0) {
                const matchingVals = await AppDataSource.getRepository(DynamicFormFieldValue)
                    .createQueryBuilder('val')
                    .where('LOWER(val.value) LIKE :q', { q: `%${cleanQ}%` })
                    .andWhere('val.submissionId IN (:...ids)', { ids: treeIdArray })
                    .select('val.submissionId', 'submissionId')
                    .getRawMany();
                matchingVals.forEach(m => subIdsWithMatchingValues.add(Number(m.submissionId)));
            }

            states = states.filter(s => {
                const treeIds = topology.getFlowTreeIds(s.submissionId);
                for (const tId of treeIds) {
                    const tIdStr = String(tId);
                    if (isHashId ? tIdStr === searchNum : tIdStr.includes(searchNum)) return true;
                    if (subIdsWithMatchingValues.has(tId)) return true;
                    const tSub = treeSubMap.get(tId);
                    if (tSub?.form?.name && tSub.form.name.toLowerCase().includes(cleanQ)) return true;
                    if (tSub?.requesterUser?.name && tSub.requesterUser.name.toLowerCase().includes(cleanQ)) return true;
                    if (tSub?.requesterUser?.email && tSub.requesterUser.email.toLowerCase().includes(cleanQ)) return true;
                }
                if (s.submission?.consecutive && s.submission.consecutive.toLowerCase().includes(cleanQ)) return true;
                if (s.stage?.name && s.stage.name.toLowerCase().includes(cleanQ)) return true;
                if (s.assignedUser?.name && s.assignedUser.name.toLowerCase().includes(cleanQ)) return true;
                if (s.assignedUser?.email && s.assignedUser.email.toLowerCase().includes(cleanQ)) return true;
                return false;
            });
        }

        // 6. Cargar prioridades privadas por etapa del usuario autenticado, filtrar y ordenar por prioridad
        const pendingPrioritiesMap = await this.loadStagePrioritiesMap(states.map(s => s.id));
        const getViewerPendingPriority = (st: DynamicSubmissionWorkflowState): StagePriorityLevel | null => {
            if (Number(st.assignedUserId) !== Number(userId)) return null;
            const rec = pendingPrioritiesMap.get(Number(st.id));
            if (!rec || Number(rec.userId) !== Number(userId)) return null;
            return rec.priority;
        };

        if (options?.priorities && options.priorities.length > 0) {
            const prioFilterSet = new Set(options.priorities.map(p => p.toLowerCase().trim()));
            states = states.filter(s => {
                const p = getViewerPendingPriority(s);
                const key = p ? p.toLowerCase() : 'none';
                return prioFilterSet.has(key);
            });
        }

        // Ordenar automáticamente: Alta -> Media -> Baja -> Sin prioridad (y dentro del mismo nivel, más recientes primero)
        states.sort((a, b) => {
            const rankDiff = this.getPrioritySortWeight(getViewerPendingPriority(a)) - this.getPrioritySortWeight(getViewerPendingPriority(b));
            if (rankDiff !== 0) return rankDiff;
            return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        });

        const total = states.length;
        const page = options?.page ? Math.max(1, options.page) : 1;
        const limit = options?.limit ? Math.max(1, options.limit) : 4;
        const pagedStates = (options?.page || options?.limit)
            ? states.slice((page - 1) * limit, page * limit)
            : states;

        const allTeams = await AppDataSource.getRepository(Team).find({ relations: ['subteams'] });
        const allUsers = await AppDataSource.getRepository(User).find({ select: ['id', 'name', 'email', 'teamId', 'status'] });
        const allSubteamUsers = await AppDataSource.getRepository(SubteamUser).find({ relations: ['user'] });

        const valRepo = AppDataSource.getRepository(DynamicFormFieldValue);
        const pagedFullTreeIdsSet = new Set<number>();
        for (const st of pagedStates) {
            topology.getFullTreeIds(st.submissionId).forEach(id => pagedFullTreeIdsSet.add(id));
        }
        const pagedFullTreeIds = Array.from(pagedFullTreeIdsSet);

        const [allStatesForPagedTrees, allValuesForPagedTrees, allCommentsForPagedTrees] = pagedFullTreeIds.length > 0
            ? await Promise.all([
                  this.loadStatesWithFormFields(pagedFullTreeIds),
                  valRepo.find({
                      where: { submissionId: In(pagedFullTreeIds) },
                      relations: ['field', 'field.form'],
                      order: { id: 'ASC' }
                  }),
                  this.getSubmissionComments(pagedFullTreeIds)
              ])
            : [[], [], []];
        const allPrioritiesForPagedTrees = await this.loadStagePrioritiesMap(allStatesForPagedTrees.map(s => s.id));

        const results = [];
        for (const state of pagedStates) {
            const treeIdsSet = topology.getFullTreeIds(state.submissionId);
            const treeIds = Array.from(treeIdsSet);
            const allStatesToInclude = allStatesForPagedTrees.filter(s => treeIdsSet.has(s.submissionId));
            const allValuesToInclude = allValuesForPagedTrees.filter(v => treeIdsSet.has(v.submissionId));
            const values = allValuesToInclude.filter(v => v.submissionId === state.submissionId);

            const rejectedStatesForSub = allStatesToInclude.filter(
                s => s.submissionId === state.submissionId && s.status === 'Rejected'
            );
            const prevState = rejectedStatesForSub.length > 0
                ? rejectedStatesForSub.reduce((prev, curr) => (new Date(curr.updatedAt).getTime() >= new Date(prev.updatedAt).getTime() ? curr : prev))
                : null;
            const rejectionNotes = prevState ? prevState.notes : null;

            const wfId = state.submission.workflowId || state.stage?.workflowId || (state.submission.form ? state.submission.form.workflowId : null);
            const wf = state.submission.workflow || (wfId ? await AppDataSource.getRepository(DynamicWorkflow).findOne({ where: { id: wfId } }) : null);
            let nextStageQuery = AppDataSource.getRepository(DynamicWorkflowStage)
                .createQueryBuilder("stage")
                .where("stage.stepOrder > :stepOrder", { stepOrder: state.stage ? state.stage.stepOrder : 0 })
                .andWhere("stage.isDeleted = :isDeleted", { isDeleted: false });

            if (wfId) {
                nextStageQuery = nextStageQuery.andWhere("(stage.workflowId = :wfId OR (stage.workflowId IS NULL AND stage.formId = :formId))", { wfId, formId: state.submission.formId });
            } else {
                nextStageQuery = nextStageQuery.andWhere("stage.formId = :formId", { formId: state.submission.formId });
            }
            const nextStage = await nextStageQuery.orderBy("stage.stepOrder", "ASC").getOne();
            const isFinalStage = !nextStage;

            const submittedValuesRaw: Record<string, string> = {};
            for (const v of allValuesToInclude) {
                if (v && v.field) {
                    submittedValuesRaw[v.field.name] = v.value || '';
                    submittedValuesRaw[`${v.field.formId}_${v.field.name}`] = v.value || '';
                    submittedValuesRaw[`field_${v.field.id}`] = v.value || '';
                }
            }

            const parentSubmissions: DynamicFormSubmission[] = [];
            let currPId = topology.parentById.get(state.submissionId) || null;
            const visitedAnc = new Set<number>([state.submissionId]);
            while (currPId && !visitedAnc.has(currPId)) {
                visitedAnc.add(currPId);
                const pSub = treeSubMap.get(currPId);
                if (pSub) {
                    parentSubmissions.unshift(pSub);
                    currPId = topology.parentById.get(currPId) || null;
                } else {
                    break;
                }
            }

            const isCorrection = (state.submission.status === 'Rejected');
            const rootRequesterId = parentSubmissions.length > 0 ? parentSubmissions[0].requesterUserId : state.submission.requesterUserId;
            const isRequesterUser = (state.assignedUserId === state.submission.requesterUserId || state.assignedUserId === rootRequesterId);
            const hasPriorApprovedStageInSub = allStatesToInclude.some(
                cs => cs.submissionId === state.submissionId && cs.status === 'Approved' && cs.id < state.id && cs.stageId !== state.stageId
            );
            const isAtStage1 = !state.stage || state.stage.stepOrder === 1;
            const isInitialRequestCorrection = isCorrection && isRequesterUser && isAtStage1 && !hasPriorApprovedStageInSub && !state.customFormIdToFill;
            const allComments = allCommentsForPagedTrees.filter(c => treeIdsSet.has(c.submissionId));
            const rejectionAttachments = prevState
                ? allComments
                      .filter(c => c.stateId === prevState.id && Array.isArray(c.attachments) && c.attachments.length > 0)
                      .flatMap(c => c.attachments)
                : [];

            const historyStages = this.buildHistoryStages(
                state.submission,
                parentSubmissions,
                allStatesToInclude,
                allValuesToInclude,
                allComments,
                allPrioritiesForPagedTrees,
                userId
            );

            const initialParentSubmissions = parentSubmissions.filter(p => p.form && (p.form.isInitialForm || p.form.isEntryForm || !p.parentSubmissionId));
            const parentSubIds = new Set(initialParentSubmissions.map(p => p.id));
            const parentVals: any[] = [];
            if (parentSubIds.size > 0) {
                const pVals = allValuesToInclude.filter(v => parentSubIds.has(v.submissionId) && !v.workflowStateId);
                const seenParentFieldIds = new Set<number>();
                for (const v of pVals) {
                    if (v && v.field && (v.field.form?.isInitialForm || v.field.form?.isEntryForm) && !seenParentFieldIds.has(v.field.id)) {
                        seenParentFieldIds.add(v.field.id);
                        let parsedMeta = v.field.metadata;
                        if (parsedMeta && typeof parsedMeta === 'string') {
                            try { parsedMeta = JSON.parse(parsedMeta); } catch(e) {}
                        }
                        parentVals.push({
                            label: v.field.label,
                            value: v.value,
                            fieldType: v.field.type,
                            metadata: parsedMeta || {},
                            formName: v.field.form ? v.field.form.name : 'Inicial'
                        });
                    }
                }
            }

            const parentForms = [];
            if (isInitialRequestCorrection) {
                const seenFormIds = new Set<number>();
                const submissionsToCorrect = [...(parentSubmissions || []), state.submission];
                const fieldRepo = AppDataSource.getRepository(DynamicFormField);
                for (const pSub of submissionsToCorrect) {
                    if (seenFormIds.has(pSub.formId)) continue;
                    seenFormIds.add(pSub.formId);

                    const fields = await fieldRepo.find({
                        where: { formId: pSub.formId, isActive: true },
                        order: { displayOrder: 'ASC' }
                    });

                    const mappedFields = fields.map((f: any) => {
                        const matchingVals = allValuesToInclude.filter(v => v && v.fieldId === f.id);
                        const latestVal = matchingVals.length > 0
                            ? matchingVals.reduce((prev, curr) => (curr.id > prev.id ? curr : prev))
                            : null;

                        let parsedMeta = f.metadata;
                        if (parsedMeta && typeof parsedMeta === 'string') {
                            try { parsedMeta = JSON.parse(parsedMeta); } catch(e) {}
                        }
                        return {
                            id: f.id,
                            name: f.name,
                            type: f.type,
                            label: f.label,
                            placeholder: f.placeholder,
                            isRequired: f.isRequired,
                            options: f.options,
                            metadata: parsedMeta,
                            isReadOnly: f.isReadOnly,
                            isActive: f.isActive,
                            defaultValueExpression: f.defaultValueExpression,
                            formulaExpression: f.formulaExpression,
                            visibilityCondition: f.visibilityCondition,
                            value: latestVal ? (latestVal.value ?? '') : ''
                        };
                    });

                    parentForms.push({
                        formId: pSub.formId,
                        formName: pSub.form ? pSub.form.name : 'Formulario',
                        fields: mappedFields
                    });
                }
            }

            let parsedAssigneeConfig: any = null;
            let isMultiForms = false;
            let cfgList: any[] = [];
            if (state.stage?.assigneeUserIds) {
                try {
                    parsedAssigneeConfig = JSON.parse(state.stage.assigneeUserIds);
                    cfgList = Array.isArray(parsedAssigneeConfig) ? parsedAssigneeConfig : (parsedAssigneeConfig.multiFormsConfig || []);
                    if (cfgList.length > 0 && (cfgList[0].sourceFormId !== undefined || cfgList[0].targetFormIdToFill !== undefined)) {
                        const priorStatesForSub = allStatesToInclude.filter((cs: any) => cs.submissionId === state.submissionId && cs.id < state.id);
                        const lastBoundaryState = [...priorStatesForSub].reverse().find(
                            (cs: any) => cs.stageId !== state.stage?.id || cs.status === 'Returned' || cs.status === 'Rejected'
                        );
                        const minStateIdForCurrentVisit = lastBoundaryState ? lastBoundaryState.id : 0;
                        const stageApprovedStates = priorStatesForSub.filter(
                            (cs: any) => cs.stageId === state.stage?.id && cs.status === 'Approved' && cs.id > minStateIdForCurrentVisit
                        );
                        if (stageApprovedStates.length === 0) {
                            isMultiForms = true;
                        }
                    }
                } catch(e) {}
            }

            const maxSelectedForms = (parsedAssigneeConfig && parsedAssigneeConfig.maxSelectedForms !== undefined) ? parsedAssigneeConfig.maxSelectedForms : null;
            const formIdToFill = isInitialRequestCorrection ? null : (isMultiForms ? -1 : (state.customFormIdToFill || state.stage?.formIdToFill || null));
            let formToFill = isInitialRequestCorrection ? null : (state.customFormToFill || state.stage?.formToFill || null);

            if (formIdToFill && formIdToFill > 0 && (!formToFill || !formToFill.fields || formToFill.fields.length === 0)) {
                formToFill = await AppDataSource.getRepository(DynamicForm).findOne({
                    where: { id: formIdToFill },
                    relations: ['fields']
                });
            }

            const stageName = state.stage ? state.stage.name : (state.customFormToFill ? state.customFormToFill.name : 'Corrección');
            const stageDescription = state.stage ? state.stage.description : '';

            let availableMultiForms: any[] = [];
            if (isMultiForms && cfgList.length > 0) {
                const sourceFormIds = cfgList.map((m: any) => m.sourceFormId).filter(Boolean);
                if (sourceFormIds.length > 0) {
                    const forms = await AppDataSource.getRepository(DynamicForm).find({
                        where: { id: In(sourceFormIds) },
                        relations: ['fields']
                    });
                    for (const m of cfgList) {
                        const frm = forms.find(f => f.id === m.sourceFormId);
                        if (frm) {
                            availableMultiForms.push({
                                formId: frm.id,
                                formName: frm.name,
                                description: frm.description,
                                fields: (frm.fields || []).filter((f: any) => f.isActive !== false).sort((a: any, b: any) => (a.displayOrder || 0) - (b.displayOrder || 0)).map((f: any) => {
                                    let parsedMeta = f.metadata;
                                    if (parsedMeta && typeof parsedMeta === 'string') {
                                        try { parsedMeta = JSON.parse(parsedMeta); } catch(e) {}
                                    }
                                    return {
                                        id: f.id,
                                        formId: f.formId,
                                        name: f.name,
                                        label: f.label,
                                        type: f.type,
                                        placeholder: f.placeholder,
                                        description: f.description,
                                        isRequired: f.isRequired,
                                        isReadOnly: f.isReadOnly,
                                        displayOrder: f.displayOrder,
                                        formulaExpression: f.formulaExpression,
                                        visibilityCondition: f.visibilityCondition,
                                        metadata: parsedMeta || {}
                                    };
                                }),
                                targetFormIdToFill: m.targetFormIdToFill,
                                assignedUserId: m.assignedUserId,
                                assignedTeamId: m.assignedTeamId
                            });
                        }
                    }
                }
            }

            const cardFieldsMap = new Map<number, { label: string; value: string; fieldType: string; metadata?: any; displayOrder: number }>();
            for (const v of allValuesToInclude) {
                if (v && v.field && v.value !== undefined && v.value !== null && v.value !== '') {
                    let parsedMeta: any = v.field.metadata;
                    if (parsedMeta && typeof parsedMeta === 'string') {
                        try { parsedMeta = JSON.parse(parsedMeta); } catch (e) {}
                    }
                    if (parsedMeta && (parsedMeta.showInCard === true || parsedMeta.showInCard === 'true')) {
                        cardFieldsMap.set(v.field.id, {
                            label: v.field.label,
                            value: v.value,
                            fieldType: v.field.type,
                            metadata: parsedMeta,
                            displayOrder: v.field.displayOrder ?? 0
                        });
                    }
                }
            }
            const cardFields = Array.from(cardFieldsMap.values())
                .sort((a, b) => a.displayOrder - b.displayOrder)
                .map(cf => ({ label: cf.label, value: cf.value, fieldType: cf.fieldType, metadata: cf.metadata }));

            const flowSubIds = this.getFlowSubmissionIds(state.submission, allStatesToInclude);
            const priorFlowStates = allStatesToInclude.filter(cs => flowSubIds.has(cs.submissionId) && cs.id < state.id);
            const priorNonPending = priorFlowStates.filter(cs => cs.status !== 'Pending');
            const lastActionedPriorState = priorNonPending.length > 0 ? priorNonPending[priorNonPending.length - 1] : null;
            const isReturnedByRequester = lastActionedPriorState?.status === 'Returned';
            const returnNotes = isReturnedByRequester ? lastActionedPriorState.notes : null;
            const returnAttachments = isReturnedByRequester && lastActionedPriorState
                ? allComments
                      .filter(c => c.stateId === lastActionedPriorState.id && Array.isArray(c.attachments) && c.attachments.length > 0)
                      .flatMap(c => c.attachments)
                : [];
            const returnedByUserName = isReturnedByRequester
                ? (lastActionedPriorState.actionedByUser?.name || state.submission.requesterUser?.name || 'Solicitante')
                : null;
            const returnedFromStageName = isReturnedByRequester ? (lastActionedPriorState.stage?.name || null) : null;
            const returnedAt = isReturnedByRequester ? lastActionedPriorState.updatedAt : null;
            const hasPreviousStageExecution = state.stageId
                ? priorFlowStates.some(cs => cs.stageId === state.stageId && cs.status === 'Approved')
                : false;
            const previousNextStageAssigneeUserId = (() => {
                if (!state.stage?.allowChooseNextStageAssignee || !nextStage) return null;
                const prevNextStates = allStatesToInclude.filter(
                    cs => cs.submissionId === state.submissionId && cs.stageId === nextStage.id && (cs.actionedByUserId || cs.assignedUserId)
                );
                if (prevNextStates.length === 0) return null;
                const latestNext = prevNextStates[prevNextStates.length - 1];
                return latestNext.actionedByUserId || latestNext.assignedUserId || null;
            })();
            const returnableStages = this.getReturnableStages(state.submission, allStatesToInclude);

            results.push({
                id: state.submissionId,
                stateId: state.id,
                submissionId: state.submissionId,
                parentSubmissionId: state.submission.parentSubmissionId,
                formId: state.submission.formId,
                requesterUserId: state.submission.requesterUserId || rootRequesterId,
                status: state.submission.status,
                submissionStatus: state.submission.status,
                consecutive: state.submission.consecutive,
                rejectionNotes,
                rejectionAttachments,
                isReturnedByRequester,
                returnNotes,
                returnAttachments,
                returnedByUserName,
                returnedFromStageName,
                returnedAt,
                hasPreviousStageExecution,
                previousNextStageAssigneeUserId,
                returnableStages,
                formName: state.submission.form.name,
                cardFields,
                requesterName: state.submission.requesterUser ? state.submission.requesterUser.name : 'Usuario',
                requesterEmail: state.submission.requesterUser ? state.submission.requesterUser.email : '',
                assignedUserId: state.assignedUserId,
                assignedUserName: (state as any).assignedUser ? (state as any).assignedUser.name : 'Sin Asignar',
                assignedUserEmail: (state as any).assignedUser ? (state as any).assignedUser.email : '',
                priority: getViewerPendingPriority(state),
                canEditPriority: Number(state.assignedUserId) === Number(userId),
                createdAt: state.submission.createdAt,
                assignedAt: state.createdAt,
                stageName: stageName,
                stageDescription: stageDescription,
                formIdToFill: formIdToFill,
                formToFill: formToFill,
                availableMultiForms,
                maxSelectedForms,
                isFinalStage,
                icon: state.submission.form.icon,
                values: values.filter(v => v && v.field && v.field.formId === state.submission.formId && !v.workflowStateId).map(v => {
                    let parsedMeta = v.field.metadata;
                    if (parsedMeta && typeof parsedMeta === 'string') {
                        try { parsedMeta = JSON.parse(parsedMeta); } catch(e) {}
                    }
                    return {
                        label: v.field.label,
                        value: v.value,
                        fieldType: v.field.type,
                        metadata: parsedMeta || {}
                    };
                }),
                parentValues: parentVals,
                parentForms,
                stageValues: values.filter(v => v && v.field && v.field.formId !== state.submission.formId).map(v => {
                    let parsedMeta = v.field.metadata;
                    if (parsedMeta && typeof parsedMeta === 'string') {
                        try { parsedMeta = JSON.parse(parsedMeta); } catch(e) {}
                    }
                    return {
                        label: v.field.label,
                        value: v.value,
                        fieldType: v.field.type,
                        metadata: parsedMeta || {},
                        formName: v.field.form ? v.field.form.name : 'Etapa'
                    };
                }),
                submittedValuesRaw,
                requireCommentOnApprove: state.stage ? !!state.stage.requireCommentOnApprove : false,
                allowChooseNextStageAssignee: state.stage ? !!state.stage.allowChooseNextStageAssignee : false,
                commentAllowedFormats: this.parseStageExtendedConfig(state.stage).commentAllowedFormats || null,
                commentMaxFileSizeMB: this.parseStageExtendedConfig(state.stage).commentMaxFileSizeMB || null,
                customStatus: state.customStatus || null,
                availableStageStatuses: this.parseStageExtendedConfig(state.stage).stageStatuses || [],
                nextStageAssigneeOptions: (() => {
                    if (!state.stage?.allowChooseNextStageAssignee || !state.stage?.nextStageAssigneeOptions) return [];
                    try {
                        const raw = this.parseStageExtendedConfig(state.stage).nextStageAssigneeOptions;
                        if (!Array.isArray(raw)) return [];
                        return raw.map((opt: any) => {
                            let defaultLabel = '';
                            if (opt.type === 'specific_user') {
                                const u = allUsers.find(u => u.id === opt.userId);
                                defaultLabel = u ? `👤 ${u.name}` : `👤 Usuario #${opt.userId}`;
                            } else if (opt.type === 'team_random') {
                                const t = allTeams.find(t => t.id === opt.teamId);
                                defaultLabel = t ? `🎲 Al azar de: ${t.name}` : `🎲 Equipo #${opt.teamId}`;
                            } else if (opt.type === 'team_members') {
                                const t = allTeams.find(t => t.id === opt.teamId);
                                defaultLabel = t ? `👥 Miembros de: ${t.name}` : `👥 Miembros de equipo #${opt.teamId}`;
                                const members = allUsers
                                    .filter(u => u.teamId === Number(opt.teamId) && (u.status === 1 || u.status === null || u.status === undefined))
                                    .map(u => ({ id: u.id, name: u.name, email: u.email }))
                                    .sort((a, b) => a.name.localeCompare(b.name));
                                return {
                                    ...opt,
                                    members,
                                    displayLabel: opt.label && opt.label.trim() ? opt.label.trim() : (defaultLabel || 'Miembros de Equipo')
                                };
                            } else if (opt.type === 'team_leader') {
                                const t = allTeams.find(t => t.id === opt.teamId);
                                defaultLabel = t ? `👔 Líder de: ${t.name}` : `👔 Líder de equipo #${opt.teamId}`;
                            } else if (opt.type === 'team_workload') {
                                const t = allTeams.find(t => t.id === opt.teamId);
                                defaultLabel = t ? `⚖️ Menor carga de: ${t.name}` : `⚖️ Equipo #${opt.teamId}`;
                            } else if (opt.type === 'subteam_random') {
                                let subName = `Subequipo #${opt.subteamId}`;
                                for (const t of allTeams) {
                                    const st = (t.subteams || []).find((s: any) => s.id === opt.subteamId);
                                    if (st) {
                                        subName = `${st.name} (${t.name})`;
                                        break;
                                    }
                                }
                                defaultLabel = `👥 Al azar de subequipo: ${subName}`;
                            } else if (opt.type === 'subteam_members') {
                                let subName = `Subequipo #${opt.subteamId}`;
                                for (const t of allTeams) {
                                    const st = (t.subteams || []).find((s: any) => s.id === opt.subteamId);
                                    if (st) {
                                        subName = `${st.name} (${t.name})`;
                                        break;
                                    }
                                }
                                defaultLabel = `👥 Miembros de subequipo: ${subName}`;
                                const members = allSubteamUsers
                                    .filter(su => su.subteamId === Number(opt.subteamId) && su.user && (su.user.status === 1 || su.user.status === null || su.user.status === undefined))
                                    .map(su => ({ id: su.user.id, name: su.user.name, email: su.user.email }))
                                    .sort((a, b) => a.name.localeCompare(b.name));
                                return {
                                    ...opt,
                                    members,
                                    displayLabel: opt.label && opt.label.trim() ? opt.label.trim() : (defaultLabel || 'Miembros de Subequipo')
                                };
                            } else if (opt.type === 'requester') {
                                defaultLabel = '👤 Solicitante Original';
                            } else if (opt.type === 'requester_boss') {
                                defaultLabel = '👔 Jefe del Solicitante';
                            }
                            return {
                                ...opt,
                                displayLabel: opt.label && opt.label.trim() ? opt.label.trim() : (defaultLabel || 'Opción de asignación')
                            };
                        });
                    } catch (e) {
                        return [];
                    }
                })(),
                historyStages,
                comments: allComments
            });
        }

        if (options?.page || options?.limit) {
            return {
                data: results,
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit)
            };
        }
        return results;
    }

    async resolveTeamUser(
        manager: any,
        teamId: number,
        strategy: 'random' | 'workload' | 'first' | 'leader' = 'random',
        excludeLeader: boolean = false,
        previousActionerId?: number
    ): Promise<number> {
        return productionAssignmentService.resolveTeamUser(manager, teamId, strategy, excludeLeader, previousActionerId);
    }

    async resolveChosenAssignee(manager: any, submission: any, currentStage: any, nextStage: any, chosenOption: any): Promise<number | undefined> {
        if (!chosenOption) return undefined;

        let opt = chosenOption;
        if (typeof opt === 'string') {
            try {
                opt = JSON.parse(opt);
            } catch (e) {
                const num = Number(opt);
                if (!isNaN(num) && num > 0) return num;
                return undefined;
            }
        }

        // If currentStage has configured nextStageAssigneeOptions, enforce that the option matches the DB configuration
        if (currentStage?.nextStageAssigneeOptions) {
            try {
                const parsedOptions = this.parseStageExtendedConfig(currentStage).nextStageAssigneeOptions;
                if (Array.isArray(parsedOptions) && parsedOptions.length > 0) {
                    const optionId = typeof opt === 'object' && opt !== null ? opt.id : opt;
                    const matched = parsedOptions.find((o: any) => o.id === optionId || (opt && o.id === opt.id));
                    if (matched) {
                        opt = { ...matched, selectedUserId: opt?.selectedUserId || (matched.type !== 'specific_user' ? opt?.userId : matched.userId) };
                    } else if (currentStage?.allowChooseNextStageAssignee) {
                        throw new Error('La opción de destinatario seleccionada no es válida o no está configurada para esta etapa.');
                    }
                }
            } catch (e: any) {
                if (e.message && e.message.includes('La opción de destinatario')) throw e;
            }
        }

        const userRepo = manager.getRepository(User);

        if (opt.type === 'specific_user' && opt.userId) {
            return Number(opt.userId);
        }

        if (opt.type === 'team_members' || opt.type === 'subteam_members') {
            const chosenId = opt.selectedUserId || opt.userId;
            const num = Number(chosenId);
            if (!isNaN(num) && num > 0) {
                const u = await userRepo.findOne({ where: { id: num } });
                if (u && (u.status === 1 || u.status === null || u.status === undefined)) {
                    return num;
                }
                throw new Error('El integrante seleccionado no es un usuario activo válido.');
            }
            throw new Error('Debe seleccionar un integrante específico del equipo o subequipo para la siguiente etapa.');
        }

        if (opt.type === 'requester') {
            return submission.requesterUserId;
        }

        if (opt.type === 'requester_boss') {
            const requester = await userRepo.findOne({ where: { id: submission.requesterUserId } });
            if (!requester?.bossId) {
                throw new Error('El solicitante no tiene un jefe inmediato configurado.');
            }
            return requester.bossId;
        }

        if (opt.type === 'previous_stage_actioner') {
            const stateRepo = manager.getRepository(DynamicSubmissionWorkflowState);
            const prevApproved = await stateRepo.findOne({
                where: { submissionId: submission.id, status: 'Approved' },
                order: { updatedAt: 'DESC' }
            });
            return prevApproved?.actionedByUserId || prevApproved?.assignedUserId || submission.requesterUserId;
        }

        if (opt.type === 'team_leader' && opt.teamId) {
            return await this.resolveTeamUser(manager, Number(opt.teamId), 'leader');
        }

        if (opt.type === 'team_workload' && opt.teamId) {
            return await this.resolveTeamUser(manager, Number(opt.teamId), 'workload', !!nextStage.excludeTeamLeader);
        }

        if (opt.type === 'team_random' && opt.teamId) {
            return await this.resolveTeamUser(manager, Number(opt.teamId), 'random', !!nextStage.excludeTeamLeader);
        }

        if (opt.type === 'subteam_random' && opt.subteamId) {
            const subteamUserRepo = manager.getRepository(SubteamUser);
            const subteamUsers = await subteamUserRepo.find({
                where: { subteamId: Number(opt.subteamId) },
                relations: ['user']
            });
            const activeUsers = subteamUsers
                .map((su: any) => su.user)
                .filter((u: any) => !!u && (u.status === 1 || u.status === undefined || u.status === null));

            let candidates = activeUsers;
            if (nextStage.excludeTeamLeader) {
                const subteam = await manager.getRepository(Subteam).findOne({ where: { id: Number(opt.subteamId) } });
                const team = opt.teamId ? await manager.getRepository(Team).findOne({ where: { id: Number(opt.teamId) } }) : null;
                const leadersToExclude = new Set([subteam?.leaderId, team?.leaderId].filter(Boolean));
                const nonLeaders = activeUsers.filter((u: any) => !leadersToExclude.has(u.id));
                if (nonLeaders.length > 0) candidates = nonLeaders;
            }

            if (candidates.length > 0) {
                const randomIndex = Math.floor(Math.random() * candidates.length);
                return candidates[randomIndex].id;
            } else {
                throw new Error('El subequipo seleccionado no tiene integrantes activos disponibles.');
            }
        }

        if (opt.userId) {
            return Number(opt.userId);
        }

        return undefined;
    }

    async createStageStates(
        manager: any,
        submission: any,
        targetStage: any,
        preferredAssigneeUserId?: number,
        customNotification?: { title: string; message: string; type?: 'info' | 'warning' | 'success' | 'error' }
    ) {
        const stateRepo = manager.getRepository(DynamicSubmissionWorkflowState);
        const userRepo = manager.getRepository(User);
        const valRepo = manager.getRepository(DynamicFormFieldValue);

        if (targetStage.assigneeType === 'subflow') {
            const subflowWfId = targetStage.formIdToFill;
            const stageRepo = manager.getRepository(DynamicWorkflowStage);

            let subflowStages: any[] = [];
            if (subflowWfId) {
                subflowStages = await stageRepo.find({
                    where: { workflowId: subflowWfId, isDeleted: false },
                    order: { stepOrder: 'ASC' }
                });
            }

            if (subflowStages.length > 0) {
                const firstSubflowStage = subflowStages[0];
                submission.currentStageId = targetStage.id;
                await manager.getRepository(DynamicFormSubmission).save(submission);

                await this.createStageStates(manager, submission, firstSubflowStage, preferredAssigneeUserId, customNotification);
                return;
            }
            throw new Error(`El sub-flujo configurado en la etapa "${targetStage.name}" no tiene etapas activas disponibles.`);
        }

        // Si la etapa ya fue ejecutada y aprobada previamente en esta solicitud (ej. tras regresar a una etapa previa),
        // preservar al responsable activo que la ejecutó originalmente a menos que se indique un destinatario explícito.
        if (!preferredAssigneeUserId && targetStage.assigneeType !== 'multiple_users') {
            const prevApprovedForStage = await stateRepo.findOne({
                where: { submissionId: submission.id, stageId: targetStage.id, status: 'Approved' },
                order: { id: 'DESC' }
            });
            const prevOwnerId = prevApprovedForStage?.actionedByUserId || prevApprovedForStage?.assignedUserId;
            if (prevOwnerId) {
                const prevOwner = await userRepo.findOne({ where: { id: prevOwnerId } });
                if (prevOwner && (prevOwner.status === 1 || prevOwner.status === null || prevOwner.status === undefined)) {
                    preferredAssigneeUserId = prevOwner.id;
                }
            }
        }

        let assigneeMappings: { userId: number, formId: number | null }[] = [];

        if (preferredAssigneeUserId) {

            assigneeMappings = [{ userId: preferredAssigneeUserId, formId: targetStage.formIdToFill || null }];
        } else if (targetStage.assigneeType === 'multiple_users') {
            if (targetStage.assigneeUserIds) {
                try {
                    const parsed = typeof targetStage.assigneeUserIds === 'string'
                        ? JSON.parse(targetStage.assigneeUserIds)
                        : targetStage.assigneeUserIds;
                    if (Array.isArray(parsed)) {
                        assigneeMappings = parsed.map((item: any) => {
                            if (typeof item === 'object' && item !== null) {
                                return {
                                    userId: Number(item.userId),
                                    formId: item.formId ? Number(item.formId) : null
                                };
                            } else {

                                return {
                                    userId: Number(item),
                                    formId: null
                                };
                            }
                        }).filter((m: any) => m.userId > 0);
                    }
                } catch (e) {
                    console.error("Error parsing AssigneeUserIds JSON:", e);
                }
            }
            if (assigneeMappings.length === 0) {
                throw new Error(`La etapa "${targetStage.name}" está configurada para múltiples usuarios pero no tiene usuarios asignados válidos.`);
            }
        } else if (targetStage.assigneeType === 'team' && targetStage.assigneeTeamId) {

            const teamUsers = await userRepo.find({
                where: { teamId: targetStage.assigneeTeamId, status: 1 }
            });
            if (teamUsers.length > 0) {
                assigneeMappings = teamUsers.map((u: any) => ({ userId: u.id, formId: targetStage.formIdToFill || null }));
            } else {
                throw new Error(`El equipo asignado a la etapa "${targetStage.name}" no tiene usuarios activos disponibles.`);
            }
        } else {
            let assigneeUserId: number | null = null;
            if (targetStage.assigneeType === 'specific_user') {
                assigneeUserId = targetStage.assigneeUserId;
            } else if (targetStage.assigneeType === 'requester') {
                assigneeUserId = submission.requesterUserId;
            } else if (targetStage.assigneeType === 'requester_boss') {
                const requester = await userRepo.findOne({ where: { id: submission.requesterUserId } });
                assigneeUserId = requester?.bossId || null;
            } else if (targetStage.assigneeType === 'previous_stage_actioner') {
                const prevApproved = await stateRepo.findOne({
                    where: { submissionId: submission.id, status: 'Approved' },
                    order: { updatedAt: 'DESC' }
                });
                assigneeUserId = prevApproved?.actionedByUserId || prevApproved?.assignedUserId || submission.requesterUserId;
            } else if (targetStage.assigneeType === 'previous_stage_team_random') {
                const prevApproved = await stateRepo.findOne({
                    where: { submissionId: submission.id, status: 'Approved' },
                    order: { updatedAt: 'DESC' }
                });
                const actionerId = prevApproved?.actionedByUserId || prevApproved?.assignedUserId || submission.requesterUserId;
                if (actionerId) {
                    const actioner = await userRepo.findOne({ where: { id: actionerId } });
                    if (actioner?.teamId) {
                        assigneeUserId = await this.resolveTeamUser(manager, actioner.teamId, 'random', !!targetStage.excludeTeamLeader, actionerId);
                    } else {
                        throw new Error(`El usuario de la etapa anterior no pertenece a ningún equipo para asignar la etapa "${targetStage.name}".`);
                    }
                }
            } else if (targetStage.assigneeType === 'team_leader' && targetStage.assigneeTeamId) {
                assigneeUserId = await this.resolveTeamUser(manager, targetStage.assigneeTeamId, 'leader');
            } else if (targetStage.assigneeType === 'subteam_random' && targetStage.assigneeSubteamId) {
                const subteamUserRepo = manager.getRepository(SubteamUser);
                const subteamUsers = await subteamUserRepo.find({
                    where: { subteamId: targetStage.assigneeSubteamId },
                    relations: ['user']
                });
                const activeUsers = subteamUsers
                    .map((su: any) => su.user)
                    .filter((u: any) => !!u && (u.status === 1 || u.status === undefined || u.status === null));
                
                let candidates = activeUsers;
                if (targetStage.excludeTeamLeader) {
                    const subteam = await manager.getRepository(Subteam).findOne({ where: { id: targetStage.assigneeSubteamId } });
                    const team = targetStage.assigneeTeamId ? await manager.getRepository(Team).findOne({ where: { id: targetStage.assigneeTeamId } }) : null;
                    const leadersToExclude = new Set([subteam?.leaderId, team?.leaderId].filter(Boolean));
                    const nonLeaders = activeUsers.filter((u: any) => !leadersToExclude.has(u.id));
                    if (nonLeaders.length > 0) candidates = nonLeaders;
                }

                if (candidates.length > 0) {
                    const randomIndex = Math.floor(Math.random() * candidates.length);
                    assigneeUserId = candidates[randomIndex].id;
                } else {
                    throw new Error(`El subequipo asignado a la etapa "${targetStage.name}" no tiene integrantes activos disponibles.`);
                }
            } else if (targetStage.assigneeType === 'team_random' && targetStage.assigneeTeamId) {
                assigneeUserId = await this.resolveTeamUser(manager, targetStage.assigneeTeamId, 'random', !!targetStage.excludeTeamLeader);
            } else if (targetStage.assigneeType === 'team_workload' && targetStage.assigneeTeamId) {
                assigneeUserId = await this.resolveTeamUser(manager, targetStage.assigneeTeamId, 'workload', !!targetStage.excludeTeamLeader);
            }

            if (!assigneeUserId) {
                throw new Error(`No se pudo determinar el usuario responsable para la etapa "${targetStage.name}" (tipo de asignación: ${targetStage.assigneeType}). Verifique la configuración del flujo.`);
            }
            assigneeMappings = [{ userId: Number(assigneeUserId), formId: null }];
        }

        for (const mapping of assigneeMappings) {
            const nextState = stateRepo.create({
                submissionId: submission.id,
                stageId: targetStage.id,
                assignedUserId: mapping.userId,
                customFormIdToFill: mapping.formId,
                status: 'Pending'
            });
            await stateRepo.save(nextState);

            try {
                await notificationService.createNotification(
                    mapping.userId,
                    customNotification?.title || 'Nueva Tarea de Flujo Asignada',
                    customNotification?.message || `Se te ha asignado la tarea: "${targetStage.name}" para la solicitud #${submission.id} (${submission.form?.name || 'Producción'})`,
                    customNotification?.type || 'info',
                    submission.id
                );
            } catch (err) {
                console.error('Error sending notification:', err);
            }
        }
    }

    private async handleSubmissionCompletion(manager: any, submission: DynamicFormSubmission): Promise<void> {
        const subRepo = manager.getRepository(DynamicFormSubmission);
        const stageRepo = manager.getRepository(DynamicWorkflowStage);
        const stateRepo = manager.getRepository(DynamicSubmissionWorkflowState);

        submission.currentStageId = null;
        submission.status = 'Completed';
        await subRepo.save(submission);

        if (!submission.parentSubmissionId) {

            let formEntity = submission.form;
            if (!formEntity && submission.formId) {
                formEntity = await manager.getRepository(DynamicForm).findOne({ where: { id: submission.formId } });
            }

            let rootMeta: any = {};
            if (formEntity?.metadata) {
                try {
                    rootMeta = typeof formEntity.metadata === 'object' ? formEntity.metadata : JSON.parse(formEntity.metadata);
                } catch(e) {}
            }
            const isClosingRequired = !!(rootMeta?.closingConfig && rootMeta.closingConfig.requireClosingStep === true);
            const closingWfId = isClosingRequired ? (rootMeta?.closingConfig?.closingWorkflowId || rootMeta?.closingConfig?.workflowId || null) : null;
            const closingFormId = isClosingRequired ? (rootMeta?.closingConfig?.closingFormId || rootMeta?.closingConfig?.formId || null) : null;

            if (isClosingRequired && closingWfId) {
                const firstClosingStage = await stageRepo.findOne({
                    where: { workflowId: closingWfId, isDeleted: false },
                    order: { stepOrder: 'ASC', id: 'ASC' }
                });
                if (firstClosingStage) {
                    submission.workflowId = closingWfId;
                    submission.currentStageId = firstClosingStage.id;
                    submission.status = 'In Progress';
                    await subRepo.save(submission);
                    await this.createStageStates(manager, submission, firstClosingStage);
                    return;
                }
            } else if (isClosingRequired && closingFormId) {
                submission.workflowId = null;
                submission.currentStageId = null;
                submission.status = 'In Progress';
                await subRepo.save(submission);

                const closingState = stateRepo.create({
                    submissionId: submission.id,
                    stageId: null as any,
                    assignedUserId: submission.requesterUserId,
                    customFormIdToFill: closingFormId,
                    status: 'Pending'
                });
                await stateRepo.save(closingState);
                try {
                    await notificationService.createNotification(
                        submission.requesterUserId,
                        'Cierre de Solicitud Requerido',
                        `Todas las áreas han finalizado. Por favor diligencia el formulario de cierre para la solicitud #${submission.id} ("${formEntity?.name || 'Solicitud'}").`,
                        'info',
                        submission.id
                    );
                } catch (err) {}
                return;
            }

            submission.workflowId = null;
            submission.currentStageId = null;
            submission.status = 'Completed';
            await subRepo.save(submission);

            try {
                await notificationService.createNotification(
                    submission.requesterUserId,
                    'Solicitud Completada',
                    `Tu solicitud #${submission.id} de "${formEntity?.name || 'Producción'}" ha sido completada y aprobada.`,
                    'success',
                    submission.id
                );
            } catch (err) {}
            return;
        }

        const pendingSiblingsCount = await subRepo.count({
            where: { parentSubmissionId: submission.parentSubmissionId, status: In(['In Progress', 'Pending', 'Rejected']) }
        });

        if (pendingSiblingsCount > 0) {

            return;
        }

        const parentSub = await subRepo.findOne({
            where: { id: submission.parentSubmissionId },
            relations: ['form', 'currentStage']
        });

        if (!parentSub) return;

        const parentWfId = parentSub.workflowId || (parentSub.form ? parentSub.form.workflowId : null);
        let parentNextStage = null;

        if (parentWfId && parentSub.currentStage) {
            parentNextStage = await stageRepo.createQueryBuilder("stage")
                .where("(stage.workflowId = :wfId OR (stage.workflowId IS NULL AND stage.formId = :formId))", { wfId: parentWfId, formId: parentSub.formId })
                .andWhere("stage.stepOrder > :stepOrder", { stepOrder: parentSub.currentStage.stepOrder })
                .andWhere("stage.isDeleted = :isDeleted", { isDeleted: false })
                .orderBy("stage.stepOrder", "ASC")
                .addOrderBy("stage.id", "ASC")
                .getOne();
        }

        if (parentNextStage) {

            parentSub.currentStageId = parentNextStage.id;
            parentSub.status = 'In Progress';
            await subRepo.save(parentSub);
            await this.createStageStates(manager, parentSub, parentNextStage);
        } else {

            await this.handleSubmissionCompletion(manager, parentSub);
        }
    }

    private serializeCommentWithAttachments(comment: string, attachments?: { name: string; url: string }[]): string {
        const text = (comment || '').trim();
        const cleanAttachments = Array.isArray(attachments)
            ? attachments.filter(a => a && a.url).map(a => ({ name: a.name || 'Adjunto', url: a.url }))
            : [];
        if (cleanAttachments.length === 0) {
            return text;
        }
        return JSON.stringify({
            __vocCommentV1: true,
            text,
            attachments: cleanAttachments
        });
    }

    private parseCommentWithAttachments(raw: string | null | undefined): {
        text: string;
        attachments: { name: string; url: string }[];
        reassignment: {
            targetType: 'requester' | 'assignee';
            fromUserId: number | null;
            fromUserName: string;
            fromUserEmail: string;
            toUserId: number | null;
            toUserName: string;
            toUserEmail: string;
            stageName: string | null;
            reason: string;
        } | null;
    } {
        if (!raw) return { text: '', attachments: [], reassignment: null };
        const trimmed = raw.trim();
        if (trimmed.startsWith('{') && trimmed.includes('"__vocCommentV1"')) {
            try {
                const parsed = JSON.parse(trimmed);
                if (parsed && parsed.__vocCommentV1) {
                    const reassignment = parsed.type === 'reassignment'
                        ? {
                            targetType: (parsed.reassignmentType === 'requester' ? 'requester' : 'assignee') as 'requester' | 'assignee',
                            fromUserId: parsed.fromUserId ?? null,
                            fromUserName: parsed.fromUserName || 'Sin asignar',
                            fromUserEmail: parsed.fromUserEmail || '',
                            toUserId: parsed.toUserId ?? null,
                            toUserName: parsed.toUserName || '',
                            toUserEmail: parsed.toUserEmail || '',
                            stageName: parsed.stageName || null,
                            reason: parsed.reason || ''
                        }
                        : null;
                    return {
                        text: typeof parsed.text === 'string' ? parsed.text : '',
                        attachments: Array.isArray(parsed.attachments) ? parsed.attachments : [],
                        reassignment
                    };
                }
            } catch (e) {}
        }
        return { text: raw, attachments: [], reassignment: null };
    }

    private async getSubmissionComments(treeIds: number[]) {
        const comments = await AppDataSource.getRepository(DynamicSubmissionComment).find({
            where: { submissionId: In(treeIds) },
            relations: ['user', 'state', 'state.stage'],
            order: { id: 'ASC' }
        });
        return comments.map(c => {
            const parsed = this.parseCommentWithAttachments(c.comment);
            return {
                id: c.id,
                submissionId: c.submissionId,
                stateId: c.stateId,
                stageId: c.state?.stageId || null,
                stageName: c.state?.stage?.name || '',
                userName: c.user?.name || '',
                userEmail: c.user?.email || '',
                comment: parsed.text,
                attachments: parsed.attachments,
                reassignment: parsed.reassignment,
                createdAt: c.createdAt
            };
        });
    }

    private validateStageCommentAttachments(stage: any, attachments: { name: string; url: string }[]) {
        if (!stage || !attachments || attachments.length === 0) return;
        const extCfg = this.parseStageExtendedConfig(stage);
        if (!extCfg.commentAllowedFormats) return;
        const allowedExts = extCfg.commentAllowedFormats
            .toLowerCase()
            .split(',')
            .map(s => s.trim())
            .filter(Boolean)
            .map(s => (s.startsWith('.') ? s : `.${s}`));
        if (allowedExts.length === 0) return;
        for (const att of attachments) {
            const fileName = (att.name || '').trim();
            const dotIdx = fileName.lastIndexOf('.');
            const ext = dotIdx >= 0 ? fileName.substring(dotIdx).toLowerCase() : '';
            if (!ext || !allowedExts.includes(ext)) {
                throw new Error(`El formato del archivo "${fileName}" no está permitido en los comentarios de esta etapa. Formatos permitidos: ${allowedExts.join(', ')}`);
            }
        }
    }

    async addApprovalComment(stateId: number, userId: number, comment: string, attachments?: { name: string; url: string }[]) {
        if (!AppDataSource.isInitialized) throw new Error('Base de datos no disponible');
        const text = (comment || '').trim();
        const cleanAttachments = Array.isArray(attachments)
            ? attachments.filter(a => a && a.url).map(a => ({ name: a.name || 'Adjunto', url: a.url }))
            : [];
        if (!text && cleanAttachments.length === 0) {
            throw new Error('Debe ingresar un comentario o adjuntar al menos un archivo');
        }

        const state = await AppDataSource.getRepository(DynamicSubmissionWorkflowState).findOne({
            where: { id: stateId, assignedUserId: userId, status: 'Pending' },
            relations: ['submission', 'submission.form', 'stage']
        });
        if (!state) throw new Error('Tarea pendiente no encontrada o ya procesada');

        this.validateStageCommentAttachments(state.stage, cleanAttachments);

        const storedComment = this.serializeCommentWithAttachments(text, cleanAttachments);

        const saved = await AppDataSource.getRepository(DynamicSubmissionComment).save({
            submissionId: state.submissionId,
            stateId: state.id,
            userId,
            comment: storedComment
        });
        const author = await AppDataSource.getRepository(User).findOneBy({ id: userId });

        const requesterId = state.submission.requesterUserId;
        if (requesterId && requesterId !== userId) {
            try {
                const notifDetail = text
                    ? `${author?.name || 'Un aprobador'} comentó en la etapa "${state.stage?.name || ''}" de la solicitud #${state.submission.id} ("${state.submission.form?.name || 'Solicitud'}"): "${text}"`
                    : `${author?.name || 'Un aprobador'} adjuntó ${cleanAttachments.length} archivo(s) en la etapa "${state.stage?.name || ''}" de la solicitud #${state.submission.id} ("${state.submission.form?.name || 'Solicitud'}").`;
                await notificationService.createNotification(
                    requesterId,
                    'Nuevo comentario en tu solicitud',
                    notifDetail,
                    'info',
                    state.submission.id
                );
            } catch (err) {
                console.error('Error sending notification:', err);
            }
        }
        return {
            id: saved.id,
            submissionId: saved.submissionId,
            stateId: state.id,
            stageId: state.stageId || null,
            stageName: state.stage?.name || '',
            userName: author?.name || '',
            userEmail: author?.email || '',
            comment: text,
            attachments: cleanAttachments,
            createdAt: saved.createdAt
        };
    }

    async actionApproval(stateId: number, userId: number, action: 'approve' | 'reject', notes: string, formValues?: Record<string, string>, consecutive?: string, chosenNextAssignee?: any, attachments?: { name: string; url: string }[]) {
        if (!AppDataSource.isInitialized) throw new Error('Base de datos no disponible');
        return await AppDataSource.transaction(async (manager) => {
            const stateRepo = manager.getRepository(DynamicSubmissionWorkflowState);
            const subRepo = manager.getRepository(DynamicFormSubmission);
            const userRepo = manager.getRepository(User);
            const stageRepo = manager.getRepository(DynamicWorkflowStage);
            const valRepo = manager.getRepository(DynamicFormFieldValue);

            const currentState = await stateRepo.findOne({
                where: { id: stateId, assignedUserId: userId, status: 'Pending' },
                relations: ['submission', 'stage', 'submission.form']
            });
            if (!currentState) throw new Error('Tarea pendiente no encontrada o ya procesada');

            const submission = currentState.submission;
            const stage = currentState.stage;

            const cleanAttachments = Array.isArray(attachments)
                ? attachments.filter(a => a && a.url).map(a => ({ name: a.name || 'Adjunto', url: a.url }))
                : [];
            const isCorrection = (submission.status === 'Rejected');
            if (cleanAttachments.length > 0) {
                this.validateStageCommentAttachments(stage, cleanAttachments);
                const commentTextForAttachment = (notes && notes.trim())
                    ? notes
                    : (isCorrection && action === 'approve' ? 'Corrección enviada' : '');
                await manager.getRepository(DynamicSubmissionComment).save({
                    submissionId: submission.id,
                    stateId: currentState.id,
                    userId,
                    comment: this.serializeCommentWithAttachments(commentTextForAttachment, cleanAttachments)
                });
            }

            const allSubStates = await stateRepo.find({
                where: { submissionId: submission.id },
                order: { id: 'ASC' }
            });
            const priorSubStates = allSubStates.filter(cs => cs.id < currentState.id);

            const lastRejectionState = isCorrection ? await stateRepo.findOne({
                where: { submissionId: submission.id, status: 'Rejected' },
                order: { id: 'DESC' },
                relations: ['stage']
            }) : null;

            if (isCorrection) {
                if (formValues) {
                    const hasPriorApprovedOtherStage = priorSubStates.some(
                        cs => cs.status === 'Approved' && cs.stageId !== stage?.id
                    );
                    const isInitialRequestCorrection = (!stage || stage.stepOrder === 1) && !hasPriorApprovedOtherStage && !currentState.customFormIdToFill;

                    const targetFormIds = new Set<number>();
                    if (currentState.customFormIdToFill) targetFormIds.add(currentState.customFormIdToFill);
                    if (stage?.formIdToFill) targetFormIds.add(stage.formIdToFill);
                    if (isInitialRequestCorrection) {
                        targetFormIds.add(submission.formId);
                        const parentSubs = await this.getAncestorSubmissions(submission.id);
                        parentSubs.forEach(p => targetFormIds.add(p.formId));
                    }

                    const valsToSave: DynamicFormFieldValue[] = [];
                    for (const fId of Array.from(targetFormIds)) {
                        const fields = await manager.getRepository(DynamicFormField).find({
                            where: { formId: fId }
                        });
                        for (const field of fields) {
                            const valStr = formValues[fId + '_' + field.name] !== undefined
                                ? formValues[fId + '_' + field.name]
                                : formValues[field.name];
                            if (valStr !== undefined && valStr !== null) {
                                // Save workflow state snapshot for history
                                valsToSave.push(valRepo.create({
                                    submissionId: submission.id,
                                    fieldId: field.id,
                                    workflowStateId: currentState.id,
                                    value: String(valStr)
                                }));
                            }
                        }
                    }
                    if (valsToSave.length > 0) {
                        await valRepo.save(valsToSave);
                    }
                }

                currentState.status = 'Approved';
                currentState.actionedByUserId = userId;
                currentState.notes = notes || 'Corrección enviada';
                await stateRepo.save(currentState);

                const previousRejectingUserId = lastRejectionState?.actionedByUserId || undefined;
                const stageToReactivate = (lastRejectionState?.stage && lastRejectionState.stage.id !== stage.id)
                    ? lastRejectionState.stage
                    : stage;

                submission.status = 'In Progress';
                submission.currentStageId = stageToReactivate.id;
                await subRepo.save(submission);

                await this.createStageStates(manager, submission, stageToReactivate, previousRejectingUserId);

                return submission;
            }

            const activatedConfigs: any[] = [];
            let multiFormsConfig: any[] = [];
            if (stage.assigneeUserIds) {
                try {
                    const parsed = JSON.parse(stage.assigneeUserIds);
                    multiFormsConfig = Array.isArray(parsed) ? parsed : (parsed.multiFormsConfig || []);
                } catch(e) {}
            }
            const isMultiFormsStage = multiFormsConfig.length > 0 && (multiFormsConfig[0].sourceFormId !== undefined || multiFormsConfig[0].targetFormIdToFill !== undefined || multiFormsConfig[0].targetSubflowFormId !== undefined || multiFormsConfig[0].targetSubflowWorkflowId !== undefined);

            const lastBoundaryState = [...priorSubStates].reverse().find(
                cs => cs.stageId !== stage.id || cs.status === 'Returned' || cs.status === 'Rejected'
            );
            const minStateIdForCurrentVisit = lastBoundaryState ? lastBoundaryState.id : 0;
            const previousApprovedInStage = priorSubStates.filter(
                cs => cs.stageId === stage.id && cs.status === 'Approved' && cs.id > minStateIdForCurrentVisit
            );
            const isInitialDispatch = isMultiFormsStage && previousApprovedInStage.length === 0;

            if (action === 'approve' && formValues) {
                if (isInitialDispatch) {

                    for (const cfg of multiFormsConfig) {
                        const sFormId = cfg.sourceFormId;
                        if (!sFormId) continue;
                        const fields = await manager.getRepository(DynamicFormField).find({
                            where: { formId: sFormId }
                        });
                        let hasFilled = false;
                        for (const field of fields) {
                            const valStr = formValues[`${sFormId}_${field.name}`] !== undefined
                                ? formValues[`${sFormId}_${field.name}`]
                                : formValues[field.name];
                            if (valStr !== undefined && valStr !== null && String(valStr).trim() !== '') {
                                hasFilled = true;
                                const fieldValue = valRepo.create({
                                    submissionId: submission.id,
                                    fieldId: field.id,
                                    value: String(valStr),
                                    workflowStateId: currentState.id
                                });
                                await valRepo.save(fieldValue);
                            }
                        }
                        if (hasFilled) {
                            activatedConfigs.push(cfg);
                        }
                    }
                } else {
                    const formIdToFill = currentState.customFormIdToFill || stage.formIdToFill;
                    if (formIdToFill && formIdToFill > 0) {
                        const fields = await manager.getRepository(DynamicFormField).find({
                            where: { formId: formIdToFill }
                        });
                        for (const field of fields) {
                            const valueStr = formValues[field.name];
                            if (valueStr !== undefined && valueStr !== null) {
                                const fieldValue = valRepo.create({
                                    submissionId: submission.id,
                                    fieldId: field.id,
                                    value: String(valueStr),
                                    workflowStateId: currentState.id
                                });
                                await valRepo.save(fieldValue);
                            }
                        }
                    }
                }
            }

            if (action === 'approve') {

                currentState.status = 'Approved';
                currentState.actionedByUserId = userId;
                currentState.notes = notes;
                await stateRepo.save(currentState);

                if (isInitialDispatch && activatedConfigs.length > 0) {
                    for (const cfg of activatedConfigs) {
                        const targetType = cfg.targetType || (cfg.targetSubflowWorkflowId || cfg.targetSubflowFormId ? 'subflow' : (cfg.assignedTeamId ? 'team_random' : 'user'));

                        if (targetType === 'subflow' || cfg.targetSubflowWorkflowId || cfg.targetSubflowFormId) {
                            const subflowTargetId = cfg.targetSubflowWorkflowId || cfg.targetSubflowFormId || cfg.sourceFormId;
                            if (subflowTargetId) {
                                const targetWorkflow = await manager.getRepository(DynamicWorkflow).findOne({ where: { id: subflowTargetId } });
                                let childFormId = cfg.sourceFormId || submission.formId;
                                let childWfId: number | null = targetWorkflow ? targetWorkflow.id : null;

                                if (!targetWorkflow) {
                                    const isForm = await manager.getRepository(DynamicForm).findOne({ where: { id: subflowTargetId } });
                                    if (isForm) {
                                        childFormId = isForm.id;
                                        childWfId = isForm.workflowId || null;
                                    } else {
                                        childWfId = subflowTargetId;
                                    }
                                }

                                if (cfg.sourceFormId) {
                                    const srcForm = await manager.getRepository(DynamicForm).findOne({ where: { id: cfg.sourceFormId } });
                                    if (srcForm) childFormId = srcForm.id;
                                }

                                const childSub = subRepo.create({
                                    formId: childFormId,
                                    workflowId: childWfId || null,
                                    requesterUserId: submission.requesterUserId,
                                    parentSubmissionId: submission.id,
                                    status: 'In Progress'
                                });
                                const savedChildSub = await subRepo.save(childSub);

                                let childStages = childWfId
                                    ? await stageRepo.find({
                                        where: { workflowId: childWfId, isDeleted: false },
                                        order: { stepOrder: 'ASC' }
                                    })
                                    : [];

                                if (childStages.length === 0 && childFormId) {
                                    childStages = await stageRepo.find({
                                        where: { formId: childFormId, isDeleted: false },
                                        order: { stepOrder: 'ASC' }
                                    });
                                }

                                if (childStages.length > 0) {
                                    const firstChildStage = childStages[0];
                                    savedChildSub.currentStageId = firstChildStage.id;
                                    await subRepo.save(savedChildSub);
                                    await this.createStageStates(manager, savedChildSub, firstChildStage);
                                } else {
                                    throw new Error(`El sub-flujo configurado (ID: ${subflowTargetId}) para la etapa "${stage.name}" no existe o no tiene etapas activas configuradas.`);
                                }
                            }
                        } else if (targetType === 'team_random' || targetType === 'team_leader' || cfg.assignedTeamId) {
                            const recipientUserId = await this.resolveTeamUser(manager, cfg.assignedTeamId!, targetType === 'team_leader' ? 'leader' : 'random');
                            const customFormIdToFill = cfg.targetFormIdToFill || null;
                            const recipientState = stateRepo.create({
                                submissionId: submission.id,
                                stageId: stage.id,
                                assignedUserId: recipientUserId,
                                customFormIdToFill: customFormIdToFill,
                                status: 'Pending'
                            });
                            await stateRepo.save(recipientState);

                            try {
                                await notificationService.createNotification(
                                    recipientUserId,
                                    'Nueva Tarea de Flujo Asignada',
                                    `Se te ha asignado una tarea en la etapa: "${stage.name}" para la solicitud #${submission.id} (${submission.form.name})`,
                                    'info',
                                    submission.id
                                );
                            } catch (err) {
                                console.error('Error sending notification:', err);
                            }
                        } else {
                            const recipientUserId = cfg.assignedUserId;
                            if (!recipientUserId) {
                                throw new Error(`La configuración de la etapa "${stage.name}" no tiene un usuario responsable asignado.`);
                            }
                            const customFormIdToFill = cfg.targetFormIdToFill || null;
                            const recipientState = stateRepo.create({
                                submissionId: submission.id,
                                stageId: stage.id,
                                assignedUserId: recipientUserId,
                                customFormIdToFill: customFormIdToFill,
                                status: 'Pending'
                            });
                            await stateRepo.save(recipientState);

                            try {
                                await notificationService.createNotification(
                                    recipientUserId,
                                    'Nueva Tarea de Flujo Asignada',
                                    `Se te ha asignado una tarea en la etapa: "${stage.name}" para la solicitud #${submission.id} (${submission.form.name})`,
                                    'info',
                                    submission.id
                                );
                            } catch (err) {
                                console.error('Error sending notification:', err);
                            }
                        }
                    }
                    submission.currentStageId = stage.id;
                    submission.status = 'In Progress';
                    await subRepo.save(submission);
                    return submission;
                }

                const pendingCount = await stateRepo.count({
                    where: { submissionId: submission.id, stageId: stage.id, status: 'Pending' }
                });

                if (pendingCount > 0) {

                    return submission;
                }

                const pendingChildSubsCount = await subRepo.count({
                    where: { parentSubmissionId: submission.id, status: In(['In Progress', 'Pending', 'Rejected']) }
                });
                if (pendingChildSubsCount > 0) {

                    return submission;
                }

                if (isMultiFormsStage && previousApprovedInStage.length > 0) {
                    const initialOwnerState = previousApprovedInStage[0];
                    const initialOwnerId = initialOwnerState.actionedByUserId || initialOwnerState.assignedUserId;

                    const isConsolidationApproval = (currentState.id !== initialOwnerState.id && currentState.assignedUserId === initialOwnerId && currentState.submissionId === submission.id);

                    if (!isConsolidationApproval) {

                        const consolidationState = stateRepo.create({
                            submissionId: submission.id,
                            stageId: stage.id,
                            assignedUserId: initialOwnerId,
                            customFormIdToFill: null,
                            status: 'Pending'
                        });
                        await stateRepo.save(consolidationState);

                        try {
                            await notificationService.createNotification(
                                initialOwnerId,
                                'Respuestas y Sub-Flujos Completados - Revisión Requerida',
                                `Todos los sub-flujos y destinatarios han respondido en la etapa "${stage.name}" de la solicitud #${submission.id}. Por favor revisa y aprueba para continuar el flujo.`,
                                'info',
                                submission.id
                            );
                        } catch (err) {
                            console.error('Error sending notification:', err);
                        }
                        submission.currentStageId = stage.id;
                        submission.status = 'In Progress';
                        await subRepo.save(submission);
                        return submission;
                    }
                }

                let currentWfId = stage.workflowId;
                let currentStepOrder = stage.stepOrder;
                let advanced = false;

                while (currentWfId) {

                    const nextStageInCurrentWf = await stageRepo.createQueryBuilder("stage")
                        .where("stage.workflowId = :wfId", { wfId: currentWfId })
                        .andWhere("stage.stepOrder > :stepOrder", { stepOrder: currentStepOrder })
                        .andWhere("stage.isDeleted = :isDeleted", { isDeleted: false })
                        .orderBy("stage.stepOrder", "ASC")
                        .addOrderBy("stage.id", "ASC")
                        .getOne();

                    if (nextStageInCurrentWf) {

                        submission.currentStageId = nextStageInCurrentWf.id;
                        submission.status = 'In Progress';
                        await subRepo.save(submission);

                        let preferredAssigneeUserId: number | undefined = undefined;
                        if (stage?.allowChooseNextStageAssignee) {
                            if (!chosenNextAssignee) {
                                throw new Error('Debe seleccionar el destinatario para la siguiente etapa.');
                            }
                            preferredAssigneeUserId = await this.resolveChosenAssignee(manager, submission, stage, nextStageInCurrentWf, chosenNextAssignee);
                            if (!preferredAssigneeUserId) {
                                throw new Error('No se pudo determinar el destinatario para la siguiente etapa a partir de la opción seleccionada.');
                            }
                        }

                        await this.createStageStates(manager, submission, nextStageInCurrentWf, preferredAssigneeUserId);
                        advanced = true;
                        break;
                    }

                    const rootWfId = submission.workflowId || (submission.form ? submission.form.workflowId : null);
                    if (currentWfId === rootWfId || !rootWfId) {
                        break;
                    }

                    const invokingStage = await stageRepo.findOne({
                        where: { assigneeType: 'subflow', formIdToFill: currentWfId, isDeleted: false }
                    });

                    if (invokingStage && invokingStage.workflowId) {
                        currentWfId = invokingStage.workflowId;
                        currentStepOrder = invokingStage.stepOrder;
                    } else {

                        currentWfId = rootWfId;
                        currentStepOrder = submission.currentStage?.stepOrder || 0;
                    }
                }

                if (!advanced) {
                    await this.handleSubmissionCompletion(manager, submission);
                }
            } else if (action === 'reject') {
                currentState.status = 'Rejected';
                currentState.actionedByUserId = userId;
                currentState.notes = notes;
                await stateRepo.save(currentState);

                await stateRepo.update(
                    { submissionId: submission.id, stageId: stage.id, status: 'Pending' },
                    { status: 'Rejected', notes: 'Rechazado por otro aprobador' }
                );

                let targetUserId: number | null = null;
                let targetStageId: number = stage.id;
                let targetCustomFormIdToFill: number | null = null;
                const targetType = stage.rejectionTargetType || 'previous_sender';
                let prevState: any = null;

                if (targetType === 'previous_sender') {
                    const wherePrevApproved: any = { submissionId: submission.id, status: 'Approved' };
                    if (!isMultiFormsStage || previousApprovedInStage.length === 0) {
                        wherePrevApproved.stageId = Not(stage.id);
                    }
                    prevState = await stateRepo.findOne({
                        where: wherePrevApproved,
                        order: { updatedAt: 'DESC' },
                        relations: ['stage', 'stage.formToFill']
                    });
                    if (prevState) {
                        targetUserId = prevState.actionedByUserId || prevState.assignedUserId;
                        targetStageId = prevState.stageId;
                        targetCustomFormIdToFill = prevState.customFormIdToFill || prevState.stage?.formIdToFill || null;
                    } else if (submission.parentSubmissionId) {

                        const parentPrevState = await stateRepo.findOne({
                            where: { submissionId: submission.parentSubmissionId, status: 'Approved' },
                            order: { updatedAt: 'DESC' },
                            relations: ['stage', 'stage.formToFill']
                        });
                        if (parentPrevState) {
                            targetUserId = parentPrevState.actionedByUserId || parentPrevState.assignedUserId;
                            targetStageId = parentPrevState.stageId;
                            targetCustomFormIdToFill = parentPrevState.customFormIdToFill || parentPrevState.stage?.formIdToFill || null;
                        } else {
                            targetUserId = submission.requesterUserId;
                            targetStageId = stage.id;
                            targetCustomFormIdToFill = null;
                        }
                    } else {
                        targetUserId = submission.requesterUserId;
                        targetStageId = stage.id;
                        targetCustomFormIdToFill = null;
                    }
                } else if (targetType === 'specific_user') {
                    targetUserId = stage.rejectionTargetUserId;
                    targetCustomFormIdToFill = stage.formIdToFill || null;
                } else if (targetType === 'team_random' && stage.rejectionTargetTeamId) {
                    const teamUsers = await userRepo.find({
                        where: { teamId: stage.rejectionTargetTeamId, status: 1 }
                    });
                    if (teamUsers.length > 0) {
                        const randIndex = Math.floor(Math.random() * teamUsers.length);
                        targetUserId = teamUsers[randIndex].id;
                    }
                    targetCustomFormIdToFill = stage.formIdToFill || null;
                }

                if (!targetUserId) targetUserId = submission.requesterUserId;
                const isReturningToInitialRequest = (!prevState && !targetCustomFormIdToFill && targetUserId === submission.requesterUserId);

                submission.status = 'Rejected';

                if (isReturningToInitialRequest && !submission.parentSubmissionId) {
                    submission.currentStageId = null;
                    targetCustomFormIdToFill = null;
                } else {
                    submission.currentStageId = targetStageId;
                }
                await subRepo.save(submission);

                const rejectedState = stateRepo.create({
                    submissionId: submission.id,
                    stageId: targetStageId,
                    assignedUserId: targetUserId,
                    customFormIdToFill: targetCustomFormIdToFill,
                    status: 'Pending'
                });
                await stateRepo.save(rejectedState);

                try {
                    await notificationService.createNotification(
                        targetUserId,
                        'Solicitud Rechazada / Devuelta',
                        `La solicitud #${submission.id} de "${currentState.submission.form.name}" ha sido devuelta. Comentarios: "${notes}"`,
                        'warning',
                        submission.id
                    );
                } catch (err) {
                    console.error('Error sending notification:', err);
                }
            }

            return submission;
        });
    }

    /**
     * Permite al usuario creador de la solicitud regresarla desde su etapa actual
     * hacia cualquier etapa previa ya ejecutada/aprobada en el mismo flujo,
     * registrando un evento lineal ('Returned') con el motivo obligatorio y
     * creando un nuevo estado 'Pending' en la etapa elegida para continuar el flujo.
     */
    async returnSubmissionToStage(
        submissionId: number,
        userId: number,
        targetStageId: number,
        notes: string,
        targetSubmissionId?: number,
        attachments?: { name: string; url: string }[]
    ) {
        if (!AppDataSource.isInitialized) throw new Error('Base de datos no disponible');

        const cleanNotes = (notes || '').trim();
        if (!cleanNotes) {
            throw new Error('Debe ingresar un comentario indicando el motivo por el cual regresa la solicitud a la etapa seleccionada.');
        }
        if (!targetStageId || isNaN(Number(targetStageId))) {
            throw new Error('Debe seleccionar una etapa previa válida a la cual regresar la solicitud.');
        }

        const cleanAttachments = Array.isArray(attachments)
            ? attachments.filter(a => a && a.url).map(a => ({ name: a.name || 'Adjunto', url: a.url }))
            : [];

        const treeIds = await this.getSubmissionTreeIds(submissionId);
        const parentSubmissions = await this.getAncestorSubmissions(submissionId);

        return await AppDataSource.transaction(async (manager) => {
            const subRepo = manager.getRepository(DynamicFormSubmission);
            const stateRepo = manager.getRepository(DynamicSubmissionWorkflowState);
            const stageRepo = manager.getRepository(DynamicWorkflowStage);
            const userRepo = manager.getRepository(User);
            const commentRepo = manager.getRepository(DynamicSubmissionComment);

            const sub = await subRepo.findOne({
                where: { id: submissionId },
                relations: ['form', 'currentStage', 'requesterUser']
            });
            if (!sub) {
                throw new Error('Solicitud no encontrada.');
            }
            if (sub.status === 'Deleted') {
                throw new Error('No es posible regresar una solicitud que ya se encuentra eliminada.');
            }

            const allRequesterIds = new Set<number>();
            if (sub.requesterUserId) allRequesterIds.add(Number(sub.requesterUserId));
            for (const p of parentSubmissions) {
                if (p.requesterUserId) allRequesterIds.add(Number(p.requesterUserId));
            }

            const currentUser = await userRepo.findOne({ where: { id: userId } });
            const allRequesterEmails = new Set<string>();
            if (sub.requesterUser?.email) allRequesterEmails.add(sub.requesterUser.email.toLowerCase().trim());
            for (const p of parentSubmissions) {
                if ((p as any).requesterUser?.email) allRequesterEmails.add((p as any).requesterUser.email.toLowerCase().trim());
            }

            const isRequester =
                allRequesterIds.has(Number(userId)) ||
                (currentUser?.email && allRequesterEmails.has(currentUser.email.toLowerCase().trim()));

            if (!isRequester) {
                throw new Error('Solo el usuario creador de la solicitud tiene permisos para regresarla a una etapa previa.');
            }

            const allStates = await stateRepo.find({
                where: { submissionId: In(treeIds) },
                relations: [
                    'stage',
                    'stage.workflow',
                    'actionedByUser',
                    'assignedUser',
                    'submission',
                    'submission.form'
                ],
                order: { id: 'ASC' }
            });

            const returnableStages = this.getReturnableStages(sub, allStates);
            const targetOption = returnableStages.find(
                rs =>
                    Number(rs.stageId) === Number(targetStageId) &&
                    (!targetSubmissionId || Number(rs.submissionId) === Number(targetSubmissionId))
            );

            if (!targetOption) {
                throw new Error('La etapa seleccionada no es una etapa previa válida para regresar en este momento.');
            }

            const targetStage = await stageRepo.findOne({
                where: { id: Number(targetOption.stageId), isDeleted: false },
                relations: ['workflow', 'formToFill']
            });
            if (!targetStage) {
                throw new Error('La etapa destino seleccionada no existe o fue eliminada.');
            }

            const targetSub =
                Number(targetOption.submissionId) === Number(sub.id)
                    ? sub
                    : await subRepo.findOne({
                          where: { id: Number(targetOption.submissionId) },
                          relations: ['form', 'currentStage', 'requesterUser']
                      });
            if (!targetSub) {
                throw new Error('No se encontró la solicitud asociada a la etapa seleccionada.');
            }

            const flowSubIds = this.getFlowSubmissionIds(sub, allStates);
            const pendingStates = allStates.filter(
                cs => flowSubIds.has(cs.submissionId) && cs.status === 'Pending'
            );
            if (pendingStates.length === 0) {
                throw new Error('La solicitud no tiene tareas pendientes activas en este momento.');
            }

            const returnHistoryNote = `[Devuelta a la etapa "${targetStage.name}"]: ${cleanNotes}`;
            for (const pState of pendingStates) {
                pState.status = 'Returned';
                pState.actionedByUserId = userId;
                pState.notes = returnHistoryNote;
                await stateRepo.save(pState);

                if (cleanAttachments.length > 0) {
                    await commentRepo.save({
                        submissionId: pState.submissionId,
                        stateId: pState.id,
                        userId,
                        comment: this.serializeCommentWithAttachments(returnHistoryNote, cleanAttachments)
                    });
                }
            }

            // Determinar ancestros de targetSub para no cerrar un padre del cual dependa targetSub
            const targetAncestorIds = new Set<number>();
            let currParentId = targetSub.parentSubmissionId;
            while (currParentId) {
                targetAncestorIds.add(currParentId);
                const parentFound = parentSubmissions.find(p => p.id === currParentId);
                currParentId = parentFound ? parentFound.parentSubmissionId : null;
            }

            // Cerrar sub-solicitudes hijas que quedaron interrumpidas cuando se regresa a una etapa padre
            const otherFlowSubIds = Array.from(flowSubIds).filter(
                id => id !== targetSub.id && !targetAncestorIds.has(id)
            );
            if (otherFlowSubIds.length > 0) {
                const otherSubs = await subRepo.find({
                    where: { id: In(otherFlowSubIds), status: In(['In Progress', 'Pending', 'Rejected']) }
                });
                for (const oSub of otherSubs) {
                    oSub.status = 'Returned';
                    oSub.currentStageId = null;
                    await subRepo.save(oSub);
                }
            }

            targetSub.currentStageId = targetStage.id;
            targetSub.status = 'In Progress';
            await subRepo.save(targetSub);

            let preferredAssigneeUserId: number | undefined = undefined;
            if (targetOption.ownerUserId) {
                const ownerUser = await userRepo.findOne({ where: { id: Number(targetOption.ownerUserId) } });
                if (ownerUser && (ownerUser.status === 1 || ownerUser.status === null || ownerUser.status === undefined)) {
                    preferredAssigneeUserId = ownerUser.id;
                }
            }

            const requesterUser = await userRepo.findOne({ where: { id: userId } });
            const requesterName = requesterUser?.name || sub.requesterUser?.name || 'El creador de la solicitud';
            const formLabel = targetSub.form?.name || sub.form?.name || 'Solicitud';

            await this.createStageStates(
                manager,
                targetSub,
                targetStage,
                preferredAssigneeUserId,
                {
                    title: 'Solicitud Regresada a tu Etapa',
                    message: `${requesterName} regresó la solicitud #${targetSub.id} ("${formLabel}") a la etapa "${targetStage.name}". Motivo: "${cleanNotes}"`,
                    type: 'warning'
                }
            );

            return targetSub;
        });
    }

    async reassignSubmissionUser(
        submissionId: number,
        adminUserId: number,
        targetType: 'requester' | 'assignee',
        newUserId: number,
        reason: string,
        stateId?: number
    ) {
        if (!AppDataSource.isInitialized) throw new Error('Base de datos no disponible');

        const cleanReason = (reason || '').trim();
        if (!cleanReason) {
            throw new Error('Debes indicar el motivo de la reasignación.');
        }

        if (targetType !== 'requester' && targetType !== 'assignee') {
            throw new Error('Tipo de reasignación inválido.');
        }

        const parsedNewUserId = Number(newUserId);
        if (!Number.isInteger(parsedNewUserId) || parsedNewUserId <= 0) {
            throw new Error('Debes seleccionar un usuario válido.');
        }

        return await AppDataSource.transaction(async (manager) => {
            const subRepo = manager.getRepository(DynamicFormSubmission);
            const stateRepo = manager.getRepository(DynamicSubmissionWorkflowState);
            const userRepo = manager.getRepository(User);
            const commentRepo = manager.getRepository(DynamicSubmissionComment);

            const [sub, adminUser, newUser] = await Promise.all([
                subRepo.findOne({
                    where: { id: submissionId },
                    relations: ['form', 'currentStage', 'requesterUser']
                }),
                userRepo.findOne({ where: { id: adminUserId } }),
                userRepo.findOne({ where: { id: parsedNewUserId } })
            ]);

            if (!sub) {
                throw new Error('Solicitud no encontrada.');
            }
            if (sub.status === 'Deleted' || sub.status === 'Cancelled') {
                throw new Error('No se puede reasignar una solicitud eliminada o cancelada.');
            }
            if (!newUser) {
                throw new Error('El usuario seleccionado no existe.');
            }
            if (newUser.status === 0) {
                throw new Error('El usuario seleccionado se encuentra deshabilitado.');
            }

            const treeIds = await this.getSubmissionTreeIds(sub.id);
            const allStates = await stateRepo.find({
                where: { submissionId: In(treeIds) },
                relations: ['stage', 'assignedUser', 'submission'],
                order: { id: 'ASC' }
            });

            const adminName = adminUser?.name || 'Administrador';
            const formLabel = sub.form?.name || 'Solicitud';

            if (targetType === 'requester') {
                const parentSubmissions = await this.getAncestorSubmissions(sub.id);
                const rootParent = parentSubmissions.length > 0 ? parentSubmissions[0] : null;
                const oldRequesterId = sub.requesterUserId || rootParent?.requesterUserId || null;
                const oldRequester =
                    sub.requesterUser ||
                    (rootParent as any)?.requesterUser ||
                    (oldRequesterId ? await userRepo.findOne({ where: { id: oldRequesterId } }) : null);

                if (oldRequesterId && Number(oldRequesterId) === parsedNewUserId) {
                    throw new Error('El usuario seleccionado ya es el solicitante actual de esta solicitud.');
                }

                // Actualizar sub y todos sus descendientes
                const allTreeSubs = await subRepo.find({ where: { id: In(treeIds) } });
                const childrenByParent = new Map<number, number[]>();
                for (const s of allTreeSubs) {
                    if (s.parentSubmissionId) {
                        const list = childrenByParent.get(s.parentSubmissionId) || [];
                        list.push(s.id);
                        childrenByParent.set(s.parentSubmissionId, list);
                    }
                }

                const idsToUpdate = new Set<number>([sub.id]);
                const queue: number[] = [sub.id];
                while (queue.length > 0) {
                    const curr = queue.shift()!;
                    const children = childrenByParent.get(curr) || [];
                    for (const childId of children) {
                        if (!idsToUpdate.has(childId)) {
                            idsToUpdate.add(childId);
                            queue.push(childId);
                        }
                    }
                }

                // Si el padre solo tiene este flujo hijo, mantener sincronizado el solicitante en el padre
                if (sub.parentSubmissionId) {
                    const siblings = childrenByParent.get(sub.parentSubmissionId) || [];
                    if (siblings.length <= 1) {
                        idsToUpdate.add(sub.parentSubmissionId);
                    }
                }

                await subRepo.update({ id: In(Array.from(idsToUpdate)) }, { requesterUserId: parsedNewUserId });

                const targetHistoryState =
                    [...allStates].reverse().find(s => s.submissionId === sub.id && s.status === 'Pending') ||
                    [...allStates].reverse().find(s => s.status === 'Pending') ||
                    [...allStates].reverse().find(s => s.submissionId === sub.id) ||
                    allStates[allStates.length - 1];

                const oldUserName = oldRequester?.name || 'Sin asignar';
                const oldUserEmail = oldRequester?.email || '';
                const summaryText = `Reasignación de solicitante por ${adminName}: de ${oldUserName} a ${newUser.name}. Motivo: ${cleanReason}`;

                if (targetHistoryState) {
                    await commentRepo.save({
                        submissionId: targetHistoryState.submissionId,
                        stateId: targetHistoryState.id,
                        userId: adminUserId,
                        comment: JSON.stringify({
                            __vocCommentV1: true,
                            type: 'reassignment',
                            reassignmentType: 'requester',
                            fromUserId: oldRequester?.id || oldRequesterId || null,
                            fromUserName: oldUserName,
                            fromUserEmail: oldUserEmail,
                            toUserId: newUser.id,
                            toUserName: newUser.name,
                            toUserEmail: newUser.email || '',
                            stageName: targetHistoryState.stage?.name || null,
                            reason: cleanReason,
                            text: summaryText,
                            attachments: []
                        })
                    });
                }

                try {
                    await notificationService.createNotification(
                        newUser.id,
                        'Solicitud Reasignada como Solicitante',
                        `${adminName} te asignó como solicitante de la solicitud #${sub.id} ("${formLabel}"). Motivo: "${cleanReason}"`,
                        'info',
                        sub.id
                    );
                } catch (err) {
                    console.error('Error sending requester reassignment notification:', err);
                }

                return {
                    submissionId: sub.id,
                    targetType,
                    stateId: targetHistoryState?.id || null,
                    fromUser: { id: oldRequester?.id || oldRequesterId || null, name: oldUserName, email: oldUserEmail },
                    toUser: { id: newUser.id, name: newUser.name, email: newUser.email || '' },
                    reason: cleanReason
                };
            }

            // targetType === 'assignee' (etapa en curso)
            const flowSubIds = this.getFlowSubmissionIds(sub, allStates);
            const activePendingStates = allStates.filter(
                st => flowSubIds.has(st.submissionId) && st.status === 'Pending'
            );

            if (activePendingStates.length === 0) {
                throw new Error('La solicitud no tiene una etapa en curso pendiente para reasignar.');
            }

            let targetState: DynamicSubmissionWorkflowState | undefined;
            if (stateId !== undefined && stateId !== null && Number(stateId) > 0) {
                targetState = activePendingStates.find(st => Number(st.id) === Number(stateId));
                if (!targetState) {
                    throw new Error('La tarea pendiente seleccionada ya no se encuentra activa para reasignar.');
                }
            } else if (activePendingStates.length === 1) {
                targetState = activePendingStates[0];
            } else {
                throw new Error('La solicitud tiene múltiples asignaciones activas; selecciona cuál deseas reasignar.');
            }

            if (Number(targetState.assignedUserId) === parsedNewUserId) {
                throw new Error('El usuario seleccionado ya tiene asignada esta etapa en curso.');
            }

            const oldAssignee =
                targetState.assignedUser ||
                (targetState.assignedUserId ? await userRepo.findOne({ where: { id: targetState.assignedUserId } }) : null);
            const oldUserName = oldAssignee?.name || 'Sin asignar';
            const oldUserEmail = oldAssignee?.email || '';
            const stageName = targetState.stage?.name || (targetState.customFormIdToFill ? 'Cierre de la Solicitud' : (sub.currentStage?.name || 'Etapa en curso'));

            await stateRepo.update({ id: targetState.id }, { assignedUserId: parsedNewUserId });
            targetState.assignedUserId = parsedNewUserId;
            targetState.assignedUser = newUser;

            const summaryText = `Reasignación de responsable en etapa "${stageName}" por ${adminName}: de ${oldUserName} a ${newUser.name}. Motivo: ${cleanReason}`;

            await commentRepo.save({
                submissionId: targetState.submissionId,
                stateId: targetState.id,
                userId: adminUserId,
                comment: JSON.stringify({
                    __vocCommentV1: true,
                    type: 'reassignment',
                    reassignmentType: 'assignee',
                    fromUserId: oldAssignee?.id || null,
                    fromUserName: oldUserName,
                    fromUserEmail: oldUserEmail,
                    toUserId: newUser.id,
                    toUserName: newUser.name,
                    toUserEmail: newUser.email || '',
                    stageName,
                    reason: cleanReason,
                    text: summaryText,
                    attachments: []
                })
            });

            try {
                await notificationService.createNotification(
                    newUser.id,
                    'Tarea de Flujo Reasignada',
                    `${adminName} te reasignó la etapa "${stageName}" de la solicitud #${targetState.submissionId} ("${formLabel}"). Motivo: "${cleanReason}"`,
                    'info',
                    targetState.submissionId
                );
                if (oldAssignee?.id && Number(oldAssignee.id) !== parsedNewUserId) {
                    await notificationService.createNotification(
                        oldAssignee.id,
                        'Tarea Reasignada a Otro Usuario',
                        `${adminName} reasignó tu etapa "${stageName}" de la solicitud #${targetState.submissionId} ("${formLabel}") a ${newUser.name}. Motivo: "${cleanReason}"`,
                        'warning',
                        targetState.submissionId
                    );
                }
            } catch (err) {
                console.error('Error sending assignee reassignment notifications:', err);
            }

            return {
                submissionId: targetState.submissionId,
                targetType,
                stateId: targetState.id,
                stageName,
                fromUser: { id: oldAssignee?.id || null, name: oldUserName, email: oldUserEmail },
                toUser: { id: newUser.id, name: newUser.name, email: newUser.email || '' },
                reason: cleanReason
            };
        });
    }

    /**
     * Permite al usuario dueño (creador) de una solicitud cancelarla mientras esté activa,
     * deteniendo todas las tareas pendientes de su flujo y dejando trazabilidad en el historial.
     */
    async cancelSubmission(submissionId: number, userId: number, notes: string): Promise<void> {
        if (!AppDataSource.isInitialized) throw new Error('Base de datos no disponible');

        const cleanNotes = (notes || '').trim();
        if (!cleanNotes) {
            throw new Error('Debes ingresar obligatoriamente un motivo para cancelar la solicitud.');
        }

        await AppDataSource.transaction(async (manager) => {
            const subRepo = manager.getRepository(DynamicFormSubmission);
            const stateRepo = manager.getRepository(DynamicSubmissionWorkflowState);
            const userRepo = manager.getRepository(User);
            const stageRepo = manager.getRepository(DynamicWorkflowStage);

            const [mainSub, currentUser] = await Promise.all([
                subRepo.findOne({
                    where: { id: submissionId },
                    relations: ['currentStage', 'form', 'requesterUser']
                }),
                userRepo.findOne({ where: { id: userId } })
            ]);

            if (!mainSub) throw new Error('Solicitud no encontrada.');
            if (!currentUser) throw new Error('Usuario no encontrado.');

            if (['Completed', 'Approved', 'Deleted', 'Cancelled', 'Blocked'].includes(mainSub.status)) {
                throw new Error('Esta solicitud ya se encuentra finalizada, cancelada o eliminada y no puede cancelarse.');
            }

            const parentSubmissions = await this.getAncestorSubmissions(mainSub.id);
            const rootParent = parentSubmissions.length > 0 ? parentSubmissions[0] : null;

            const ownerIds = new Set<number>();
            const ownerEmails = new Set<string>();
            if (mainSub.requesterUserId) {
                ownerIds.add(Number(mainSub.requesterUserId));
                if (mainSub.requesterUser?.email) {
                    ownerEmails.add(mainSub.requesterUser.email.toLowerCase().trim());
                }
            } else if (rootParent) {
                if (rootParent.requesterUserId) ownerIds.add(Number(rootParent.requesterUserId));
                if ((rootParent as any).requesterUser?.email) {
                    ownerEmails.add((rootParent as any).requesterUser.email.toLowerCase().trim());
                }
            }

            const isOwner =
                ownerIds.has(Number(userId)) ||
                (!!currentUser.email && ownerEmails.has(currentUser.email.toLowerCase().trim()));

            if (!isOwner) {
                throw new Error('Solo el usuario dueño (creador) de la solicitud tiene permisos para cancelarla.');
            }

            const treeIds = await this.getSubmissionTreeIds(mainSub.id);
            const treeSubs = await subRepo.find({
                where: { id: In(treeIds) },
                relations: ['currentStage', 'form', 'requesterUser']
            });

            // Determinar mainSub y todos sus subflujos descendientes (sin afectar flujos hermanos de otras áreas)
            const childrenByParent = new Map<number, DynamicFormSubmission[]>();
            for (const s of treeSubs) {
                if (s.parentSubmissionId) {
                    const list = childrenByParent.get(s.parentSubmissionId) || [];
                    list.push(s);
                    childrenByParent.set(s.parentSubmissionId, list);
                }
            }

            const branchIds = new Set<number>([mainSub.id]);
            const queue: number[] = [mainSub.id];
            while (queue.length > 0) {
                const currId = queue.shift()!;
                const children = childrenByParent.get(currId) || [];
                for (const child of children) {
                    if (!branchIds.has(child.id)) {
                        branchIds.add(child.id);
                        queue.push(child.id);
                    }
                }
            }

            // Si el padre solo tiene flujos ya cancelados/eliminados (o únicamente este flujo), marcar también el padre
            if (mainSub.parentSubmissionId) {
                const siblings = childrenByParent.get(mainSub.parentSubmissionId) || [];
                const hasOtherActiveSiblings = siblings.some(
                    s => s.id !== mainSub.id && !['Deleted', 'Cancelled'].includes(s.status)
                );
                if (!hasOtherActiveSiblings) {
                    branchIds.add(mainSub.parentSubmissionId);
                }
            }

            const originalStageId = mainSub.currentStageId;
            const branchIdList = Array.from(branchIds);

            await subRepo.update(
                { id: In(branchIdList) },
                { status: 'Cancelled', currentStageId: null }
            );

            const pendingStates = await stateRepo.find({
                where: { submissionId: In(branchIdList), status: 'Pending' }
            });

            const affectedAssigneeIds = new Set<number>();
            for (const pState of pendingStates) {
                if (pState.assignedUserId && Number(pState.assignedUserId) !== Number(userId)) {
                    affectedAssigneeIds.add(Number(pState.assignedUserId));
                }
                pState.status = 'Cancelled';
                pState.actionedByUserId = userId;
                pState.notes = cleanNotes;
                await stateRepo.save(pState);
            }

            const alreadyHasCancelledState = pendingStates.some(p => p.submissionId === mainSub.id);
            if (!alreadyHasCancelledState) {
                let stageId = originalStageId;
                if (!stageId) {
                    const lastState = await stateRepo.findOne({
                        where: { submissionId: mainSub.id },
                        order: { id: 'DESC' }
                    });
                    stageId = lastState?.stageId || null;
                }
                if (!stageId && mainSub.workflowId) {
                    const firstStage = await stageRepo.findOne({
                        where: { workflowId: mainSub.workflowId, isDeleted: false },
                        order: { stepOrder: 'ASC' }
                    });
                    stageId = firstStage?.id || null;
                }
                if (!stageId && mainSub.formId) {
                    const formStage = await stageRepo.findOne({
                        where: { formId: mainSub.formId, isDeleted: false },
                        order: { stepOrder: 'ASC' }
                    });
                    stageId = formStage?.id || null;
                }

                if (stageId) {
                    const cancelState = stateRepo.create({
                        submissionId: mainSub.id,
                        stageId,
                        assignedUserId: userId,
                        actionedByUserId: userId,
                        status: 'Cancelled',
                        notes: cleanNotes
                    });
                    await stateRepo.save(cancelState);
                }
            }

            const formLabel = mainSub.form?.name || 'Solicitud';
            for (const targetUserId of affectedAssigneeIds) {
                try {
                    await notificationService.createNotification(
                        targetUserId,
                        'Solicitud Cancelada por el Solicitante',
                        `${currentUser.name} canceló la solicitud #${mainSub.id} ("${formLabel}"). Motivo: "${cleanNotes}"`,
                        'warning',
                        mainSub.id
                    );
                } catch (err) {
                    console.error('Error sending cancellation notification:', err);
                }
            }
        });
    }
}
