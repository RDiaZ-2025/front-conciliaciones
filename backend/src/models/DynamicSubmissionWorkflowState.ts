import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, ManyToOne, JoinColumn } from 'typeorm';
import { DynamicFormSubmission } from './DynamicFormSubmission';
import { DynamicWorkflowStage } from './DynamicWorkflowStage';
import { User } from './User';
import { DynamicForm } from './DynamicForm';

@Entity('DynamicSubmissionWorkflowState')
export class DynamicSubmissionWorkflowState {
  @PrimaryGeneratedColumn({ name: 'Id' })
  id!: number;

  @Column({ name: 'SubmissionId', type: 'int', nullable: false })
  submissionId!: number;

  @Column({ name: 'StageId', type: 'int', nullable: false })
  stageId!: number;

  @Column({ name: 'AssignedUserId', type: 'int', nullable: false })
  assignedUserId!: number;

  @Column({ name: 'Status', type: 'nvarchar', length: 50, default: 'Pending' })
  status!: string;

  @Column({ name: 'CustomStatus', type: 'nvarchar', length: 150, nullable: true })
  customStatus!: string | null;

  @Column({ name: 'ActionedByUserId', type: 'int', nullable: true })
  actionedByUserId!: number | null;

  @Column({ name: 'Notes', type: 'nvarchar', length: 'max', nullable: true })
  notes!: string | null;

  @Column({ name: 'CustomFormIdToFill', type: 'int', nullable: true })
  customFormIdToFill!: number | null;

  @CreateDateColumn({ name: 'CreatedAt', type: 'datetime' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'UpdatedAt', type: 'datetime' })
  updatedAt!: Date;

  @ManyToOne(() => DynamicFormSubmission, (sub) => sub.workflowStates)
  @JoinColumn({ name: 'SubmissionId' })
  submission!: DynamicFormSubmission;

  @ManyToOne(() => DynamicWorkflowStage)
  @JoinColumn({ name: 'StageId' })
  stage!: DynamicWorkflowStage;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'AssignedUserId' })
  assignedUser!: User;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'ActionedByUserId' })
  actionedByUser!: User | null;

  @ManyToOne(() => DynamicForm)
  @JoinColumn({ name: 'CustomFormIdToFill' })
  customFormToFill!: DynamicForm | null;
}
