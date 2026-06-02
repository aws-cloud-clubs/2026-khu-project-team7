#!/usr/bin/env node
import * as cdk from "aws-cdk-lib";
import { CloudShelfStack } from "./cloudshelf-stack";

const app = new cdk.App();

new CloudShelfStack(app, "CloudShelfStack", {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION ?? "ap-northeast-2"
  }
});

