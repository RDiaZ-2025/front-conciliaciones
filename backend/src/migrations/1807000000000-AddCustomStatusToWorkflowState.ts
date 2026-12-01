import { MigrationInterface, QueryRunner } from "typeorm";

export class AddCustomStatusToWorkflowState1807000000000 implements MigrationInterface {
    name = 'AddCustomStatusToWorkflowState1807000000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            IF COL_LENGTH(N'[dbo].[DynamicSubmissionWorkflowState]', N'CustomStatus') IS NULL
            BEGIN
                ALTER TABLE [DynamicSubmissionWorkflowState]
                ADD [CustomStatus] nvarchar(150) NULL;
            END
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            IF COL_LENGTH(N'[dbo].[DynamicSubmissionWorkflowState]', N'CustomStatus') IS NOT NULL
            BEGIN
                ALTER TABLE [DynamicSubmissionWorkflowState]
                DROP COLUMN [CustomStatus];
            END
        `);
    }
}
