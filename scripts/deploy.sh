#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

region=${AWS_REGION:-${AWS_DEFAULT_REGION:-us-east-1}}
stack=${MERIDIAN_STACK:-meridian-workspace}
email=${MERIDIAN_ADMIN_EMAIL:-}
export AWS_PAGER=""
export AWS_EC2_METADATA_DISABLED=true
aws_cli() { aws --region "$region" "$@"; }

existing=$(aws_cli cloudformation describe-stacks --stack-name "$stack" --query 'Stacks[0].Parameters' --output json 2>&1) || {
  if [[ "$existing" == *"does not exist"* ]]; then existing='[]'; else printf '%s\n' "$existing" >&2; exit 1; fi
}
parameter() {
  python3 -c 'import json, sys; print(next((p["ParameterValue"] for p in json.load(sys.stdin) if p["ParameterKey"] == sys.argv[1]), ""))' "$1" <<< "$existing"
}
domain=${MERIDIAN_DOMAIN-$(parameter DomainName)}
certificate=${MERIDIAN_CERTIFICATE_ARN-$(parameter CertificateArn)}
mode=${MERIDIAN_DOMAIN_MODE-$(parameter DomainMode)}
mode=${mode:-active}
if [[ "$existing" == '[]' && -z "$email" ]]; then
  printf '%s\n' 'Set MERIDIAN_ADMIN_EMAIL for the first deployment.' >&2
  exit 1
fi
if [[ -n "$domain" && -z "$certificate" ]]; then
  printf '%s\n' 'Set MERIDIAN_CERTIFICATE_ARN to an issued ACM certificate in the target region.' >&2
  exit 1
fi

account=$(aws_cli sts get-caller-identity --query Account --output text)
bucket="meridian-deploy-${account}-${region}"
if ! aws_cli s3api head-bucket --bucket "$bucket" --expected-bucket-owner "$account" >/dev/null 2>&1; then
  location=()
  if [[ "$region" != us-east-1 ]]; then location+=(--create-bucket-configuration "LocationConstraint=$region"); fi
  aws_cli s3api create-bucket --bucket "$bucket" ${location[@]+"${location[@]}"} >/dev/null
fi
aws_cli s3api put-public-access-block --expected-bucket-owner "$account" --bucket "$bucket" \
  --public-access-block-configuration 'BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true'
aws_cli s3api put-bucket-lifecycle-configuration --expected-bucket-owner "$account" --bucket "$bucket" \
  --lifecycle-configuration '{"Rules":[{"ID":"ExpireMeridianBuilds","Filter":{"Prefix":"meridian/"},"Status":"Enabled","Expiration":{"Days":30}}]}' >/dev/null
if [[ ! -d node_modules/aws-jwt-verify ]]; then npm ci --omit=dev; fi
bundle=$(python3 scripts/package.py)
artifact_parameters=()
while IFS=$'\t' read -r key_name filename key; do
  aws_cli s3 cp "$filename" "s3://$bucket/$key" --only-show-errors
  artifact_parameters+=("$key_name=$key")
done <<< "$bundle"
suffix=$(parameter DomainSuffix)
suffix=${suffix:-$(printf '%s' "${account}/${region}/${stack}" | shasum -a 256 | cut -c 1-12)}
aws_cli cloudformation deploy --stack-name "$stack" --template-file .build/workspace.json \
  --capabilities CAPABILITY_IAM --no-fail-on-empty-changeset \
  --parameter-overrides "DeployBucket=$bucket" "DomainSuffix=$suffix" "${artifact_parameters[@]}" \
    "DomainName=$domain" "CertificateArn=$certificate" "DomainMode=$mode"

output() {
  aws_cli cloudformation describe-stacks --stack-name "$stack" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue | [0]" --output text
}
if [[ -n "$email" ]]; then
  pool=$(output UserPoolId)
  user_out=$(mktemp)
  trap 'unlink "$user_out"' EXIT
  if ! aws_cli cognito-idp admin-get-user --user-pool-id "$pool" --username "$email" >"$user_out" 2>&1; then
    if [[ $(<"$user_out") != *UserNotFoundException* ]]; then cat "$user_out" >&2; exit 1; fi
    aws_cli cognito-idp admin-create-user --user-pool-id "$pool" --username "$email" \
      --user-attributes "Name=email,Value=$email" "Name=email_verified,Value=true" \
      --desired-delivery-mediums EMAIL --query User.UserStatus --output text
  fi
  aws_cli cognito-idp admin-add-user-to-group --user-pool-id "$pool" --username "$email" --group-name Administrators
fi
url=$(output WorkspaceUrl)
printf 'Workspace URL: %s\n' "$url"
if [[ -n "$domain" ]]; then printf 'DNS target: %s\n' "$(output RegionalDnsTarget)"; fi
