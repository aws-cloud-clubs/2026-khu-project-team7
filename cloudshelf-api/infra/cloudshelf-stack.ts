import * as path from "path";
import * as cdk from "aws-cdk-lib";
import { Duration, RemovalPolicy, Stack, StackProps } from "aws-cdk-lib";
import * as apigwv2 from "aws-cdk-lib/aws-apigatewayv2";
import * as integrations from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as cloudwatch from "aws-cdk-lib/aws-cloudwatch";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as eventSources from "aws-cdk-lib/aws-lambda-event-sources";
import * as logs from "aws-cdk-lib/aws-logs";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as sqs from "aws-cdk-lib/aws-sqs";
import { Construct } from "constructs";

export class CloudShelfStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const documentsBucket = new s3.Bucket(this, "DocumentsBucket", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      cors: [
        {
          allowedHeaders: ["*"],
          allowedMethods: [s3.HttpMethods.PUT],
          allowedOrigins: ["*"]
        }
      ],
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.RETAIN
    });

    const libraryTable = new dynamodb.Table(this, "LibraryTable", {
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      partitionKey: { name: "pk", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "sk", type: dynamodb.AttributeType.STRING },
      pointInTimeRecoverySpecification: {
        pointInTimeRecoveryEnabled: true
      },
      removalPolicy: RemovalPolicy.RETAIN
    });

    const agentQueue = new sqs.Queue(this, "AgentQueue", {
      visibilityTimeout: Duration.minutes(5),
      retentionPeriod: Duration.days(4)
    });

    const commonEnvironment = {
      DOCUMENTS_BUCKET: documentsBucket.bucketName,
      LIBRARY_TABLE: libraryTable.tableName,
      AGENT_QUEUE_URL: agentQueue.queueUrl,
      DEFAULT_USER_ID: "demo-user"
    };

    const apiLogGroup = new logs.LogGroup(this, "ApiLogGroup", {
      logGroupName: "/aws/lambda/cloudshelf-api",
      retention: logs.RetentionDays.ONE_WEEK,
      removalPolicy: RemovalPolicy.DESTROY
    });

    const apiFunction = new lambda.Function(this, "ApiFunction", {
      functionName: "cloudshelf-api",
      runtime: lambda.Runtime.PYTHON_3_12,
      architecture: lambda.Architecture.ARM_64,
      handler: "app.handler",
      code: lambda.Code.fromAsset(path.join(__dirname, "../lambdas/api")),
      timeout: Duration.seconds(20),
      memorySize: 512,
      environment: commonEnvironment,
      logGroup: apiLogGroup
    });

    const bundlePythonDeps = this.node.tryGetContext("bundlePythonDeps") === "true";
    const workerCode = bundlePythonDeps
      ? lambda.Code.fromAsset(path.join(__dirname, "../lambdas/worker"), {
          bundling: {
            image: lambda.Runtime.PYTHON_3_12.bundlingImage,
            command: [
              "bash",
              "-c",
              "pip install -r requirements.txt -t /asset-output && cp -au . /asset-output"
            ]
          }
        })
      : lambda.Code.fromAsset(path.join(__dirname, "../lambdas/worker"));

    const workerLogGroup = new logs.LogGroup(this, "WorkerLogGroup", {
      logGroupName: "/aws/lambda/cloudshelf-worker",
      retention: logs.RetentionDays.ONE_WEEK,
      removalPolicy: RemovalPolicy.DESTROY
    });

    const workerFunction = new lambda.Function(this, "WorkerFunction", {
      functionName: "cloudshelf-worker",
      runtime: lambda.Runtime.PYTHON_3_12,
      architecture: lambda.Architecture.ARM_64,
      handler: "app.handler",
      code: workerCode,
      timeout: Duration.minutes(3),
      memorySize: 1024,
      environment: {
        ...commonEnvironment,
        USE_BEDROCK: "true",
        EMBEDDING_MODEL_ID: "amazon.titan-embed-text-v2:0",
        TEXT_MODEL_ID: "anthropic.claude-3-haiku-20240307-v1:0"
      },
      logGroup: workerLogGroup
    });

    workerFunction.addEventSource(
      new eventSources.SqsEventSource(agentQueue, {
        batchSize: 3,
        maxBatchingWindow: Duration.seconds(10)
      })
    );

    documentsBucket.grantReadWrite(apiFunction);
    documentsBucket.grantReadWrite(workerFunction);
    libraryTable.grantReadWriteData(apiFunction);
    libraryTable.grantReadWriteData(workerFunction);
    agentQueue.grantSendMessages(apiFunction);
    agentQueue.grantConsumeMessages(workerFunction);

    workerFunction.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["bedrock:InvokeModel"],
        resources: ["*"]
      })
    );

    const httpApi = new apigwv2.HttpApi(this, "HttpApi", {
      corsPreflight: {
        allowHeaders: ["Content-Type", "Authorization", "x-cloudshelf-user"],
        allowMethods: [
          apigwv2.CorsHttpMethod.GET,
          apigwv2.CorsHttpMethod.POST,
          apigwv2.CorsHttpMethod.OPTIONS
        ],
        allowOrigins: ["*"],
        maxAge: Duration.days(1)
      }
    });

    const apiIntegration = new integrations.HttpLambdaIntegration("ApiIntegration", apiFunction);

    httpApi.addRoutes({
      path: "/{proxy+}",
      methods: [apigwv2.HttpMethod.ANY],
      integration: apiIntegration
    });

    httpApi.addRoutes({
      path: "/",
      methods: [apigwv2.HttpMethod.ANY],
      integration: apiIntegration
    });

    const dashboard = new cloudwatch.Dashboard(this, "Dashboard", {
      dashboardName: "CloudShelf-MVP"
    });

    dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: "API latency and errors",
        left: [apiFunction.metricDuration()],
        right: [apiFunction.metricErrors()]
      }),
      new cloudwatch.GraphWidget({
        title: "Agent worker duration and queue depth",
        left: [workerFunction.metricDuration()],
        right: [
          agentQueue.metricApproximateNumberOfMessagesVisible({
            label: "visible messages"
          })
        ]
      })
    );

    new cloudwatch.Alarm(this, "ApiErrorAlarm", {
      metric: apiFunction.metricErrors(),
      threshold: 5,
      evaluationPeriods: 1,
      alarmDescription: "CloudShelf API Lambda error count exceeded threshold."
    });

    new cdk.CfnOutput(this, "ApiUrl", {
      value: httpApi.url ?? "unknown"
    });

    new cdk.CfnOutput(this, "DocumentsBucketName", {
      value: documentsBucket.bucketName
    });
  }
}
