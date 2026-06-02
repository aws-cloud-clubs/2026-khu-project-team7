import { strict as assert } from "node:assert";
import * as cdk from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { CloudShelfStack } from "../infra/cloudshelf-stack";

const app = new cdk.App({
  context: {
    bundlePythonDeps: "false"
  }
});
const stack = new CloudShelfStack(app, "CloudShelfInfraTest");
const template = Template.fromStack(stack);

template.resourceCountIs("AWS::SQS::Queue", 2);
template.resourceCountIs("AWS::CloudWatch::Alarm", 4);
template.resourceCountIs("AWS::Budgets::Budget", 1);

template.hasResourceProperties("AWS::S3::Bucket", {
  CorsConfiguration: {
    CorsRules: [
      {
        AllowedHeaders: ["*"],
        AllowedMethods: ["PUT"],
        AllowedOrigins: ["*"]
      }
    ]
  }
});

template.hasResourceProperties("AWS::DynamoDB::Table", {
  BillingMode: "PAY_PER_REQUEST",
  PointInTimeRecoverySpecification: {
    PointInTimeRecoveryEnabled: true
  }
});

template.hasResource("AWS::S3::Bucket", {
  DeletionPolicy: "Delete",
  UpdateReplacePolicy: "Delete"
});

template.hasResource("AWS::DynamoDB::Table", {
  DeletionPolicy: "Delete",
  UpdateReplacePolicy: "Delete"
});

template.hasResourceProperties(
  "AWS::SQS::Queue",
  Match.objectLike({
    RedrivePolicy: Match.objectLike({
      maxReceiveCount: 3
    }),
    VisibilityTimeout: 960
  })
);

template.hasResourceProperties(
  "AWS::Lambda::Function",
  Match.objectLike({
    Environment: {
      Variables: Match.objectLike({
        ALLOW_LOCAL_MODEL_FALLBACK: "false",
        MAX_DOCUMENT_BYTES: "20971520",
        MAX_DOCUMENT_CHUNKS: "800",
        MAX_LIBRARY_CHUNKS: "3000",
        USE_BEDROCK: "true"
      })
    },
    FunctionName: "cloudshelf-worker",
    ReservedConcurrentExecutions: Match.absent(),
    Timeout: 900
  })
);

template.hasResourceProperties("AWS::Lambda::EventSourceMapping", {
  BatchSize: 1,
  FunctionResponseTypes: ["ReportBatchItemFailures"]
});

template.hasResourceProperties("AWS::IAM::Policy", {
  PolicyDocument: {
    Statement: Match.arrayWith([
      Match.objectLike({
        Action: "aws-marketplace:Subscribe",
        Condition: {
          "ForAnyValue:StringEquals": {
            "aws-marketplace:ProductId": "prod-ozonys2hmmpeu"
          }
        },
        Effect: "Allow",
        Resource: "*"
      }),
      Match.objectLike({
        Action: ["aws-marketplace:Unsubscribe", "aws-marketplace:ViewSubscriptions"],
        Effect: "Allow",
        Resource: "*"
      })
    ])
  }
});

template.hasResourceProperties("AWS::Budgets::Budget", {
  Budget: {
    BudgetLimit: {
      Amount: 10,
      Unit: "USD"
    },
    BudgetName: "CloudShelf-MVP-Monthly",
    BudgetType: "COST",
    TimeUnit: "MONTHLY"
  }
});

const outputs = template.findOutputs("*");
assert.ok(outputs.ApiUrl, "ApiUrl output is required");
assert.ok(outputs.DocumentsBucketName, "DocumentsBucketName output is required");
assert.ok(outputs.AgentQueueName, "AgentQueueName output is required");
assert.ok(outputs.AgentDeadLetterQueueName, "AgentDeadLetterQueueName output is required");
assert.deepEqual(outputs.DataRetentionMode, { Value: "destroy" });

const notifiedApp = new cdk.App({
  context: {
    budgetEmail: "alerts@example.com",
    bundlePythonDeps: "false"
  }
});
const notifiedTemplate = Template.fromStack(new CloudShelfStack(notifiedApp, "CloudShelfBudgetNotificationTest"));
notifiedTemplate.hasResourceProperties("AWS::Budgets::Budget", {
  NotificationsWithSubscribers: Match.arrayWith([
    Match.objectLike({
      Notification: {
        ComparisonOperator: "GREATER_THAN",
        NotificationType: "ACTUAL",
        Threshold: 50,
        ThresholdType: "PERCENTAGE"
      }
    }),
    Match.objectLike({
      Notification: {
        ComparisonOperator: "GREATER_THAN",
        NotificationType: "FORECASTED",
        Threshold: 80,
        ThresholdType: "PERCENTAGE"
      }
    })
  ])
});

const retainedApp = new cdk.App({
  context: {
    bundlePythonDeps: "false",
    retainData: "true"
  }
});
const retainedTemplate = Template.fromStack(new CloudShelfStack(retainedApp, "CloudShelfRetainedDataTest"));
retainedTemplate.hasResource("AWS::S3::Bucket", {
  DeletionPolicy: "Retain",
  UpdateReplacePolicy: "Retain"
});
retainedTemplate.hasResource("AWS::DynamoDB::Table", {
  DeletionPolicy: "Retain",
  UpdateReplacePolicy: "Retain"
});
assert.deepEqual(retainedTemplate.findOutputs("*").DataRetentionMode, { Value: "retain" });

const reservedConcurrencyApp = new cdk.App({
  context: {
    bundlePythonDeps: "false",
    workerReservedConcurrency: "20"
  }
});
const reservedConcurrencyTemplate = Template.fromStack(
  new CloudShelfStack(reservedConcurrencyApp, "CloudShelfReservedConcurrencyTest")
);
reservedConcurrencyTemplate.hasResourceProperties("AWS::Lambda::Function", {
  FunctionName: "cloudshelf-worker",
  ReservedConcurrentExecutions: 20
});

console.log("CloudShelf CDK assertions passed");
