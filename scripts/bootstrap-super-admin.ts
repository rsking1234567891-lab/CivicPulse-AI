import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { Writable } from "node:stream";
import { AppError, disconnectPrisma, getPrismaClient } from "../src/lib";
import { BootstrapService } from "../src/services/backend/bootstrap.service";

function loadLocalEnvironmentFiles(): void {
  for (const envFile of [".env.local", ".env"]) {
    const fullPath = path.resolve(process.cwd(), envFile);
    if (fs.existsSync(fullPath) && typeof process.loadEnvFile === "function") {
      process.loadEnvFile(fullPath);
    }
  }
}

class MutableHiddenStdout extends Writable {
  public muted = false;

  override _write(
    chunk: Buffer | string,
    encoding: BufferEncoding,
    callback: (error?: Error | null) => void
  ): void {
    if (!this.muted) {
      process.stdout.write(chunk, encoding);
    }
    callback();
  }
}

async function promptVisible(
  rl: readline.Interface,
  stdoutControl: MutableHiddenStdout,
  question: string
): Promise<string> {
  stdoutControl.muted = false;
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      resolve(answer.trim());
    });
  });
}

async function promptHidden(
  rl: readline.Interface,
  stdoutControl: MutableHiddenStdout,
  question: string
): Promise<string> {
  stdoutControl.muted = false;
  process.stdout.write(question);
  stdoutControl.muted = true;

  return new Promise((resolve) => {
    rl.question("", (answer) => {
      stdoutControl.muted = false;
      process.stdout.write("\n");
      resolve(answer);
    });
  });
}

async function main(): Promise<void> {
  if (process.argv.slice(2).length > 0) {
    console.error(
      "Security error: Command-line arguments are forbidden. Run `npm run admin:bootstrap` interactively without passing secrets or account fields."
    );
    process.exitCode = 1;
    return;
  }

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error(
      "Interactive TTY terminal is required for hidden bootstrap secret and password input."
    );
    process.exitCode = 1;
    return;
  }

  loadLocalEnvironmentFiles();

  const stdoutControl = new MutableHiddenStdout();
  const rl = readline.createInterface({
    input: process.stdin,
    output: stdoutControl,
    terminal: true,
  });

  try {
    console.info("CivicPulse AI — One-Time SUPER_ADMIN Bootstrap");
    console.info(
      "All sensitive inputs (bootstrap secret and password) are hidden.\n"
    );

    const fullName = await promptVisible(
      rl,
      stdoutControl,
      "Full Name: "
    );
    const email = await promptVisible(
      rl,
      stdoutControl,
      "Official Email Address: "
    );
    const rawPhone = await promptVisible(
      rl,
      stdoutControl,
      "10-digit Indian Mobile Number (optional, press Enter to skip): "
    );
    const bootstrapSecret = await promptHidden(
      rl,
      stdoutControl,
      "Bootstrap Secret (hidden): "
    );
    const password = await promptHidden(
      rl,
      stdoutControl,
      "Password (min 8 chars, upper/lower/digit/special, hidden): "
    );
    const confirmPassword = await promptHidden(
      rl,
      stdoutControl,
      "Confirm Password (hidden): "
    );

    if (password !== confirmPassword) {
      console.error("Error: Password and confirmation do not match.");
      process.exitCode = 1;
      return;
    }

    const prisma = getPrismaClient();
    const bootstrapService = new BootstrapService(prisma);
    const result = await bootstrapService.bootstrapFirstSuperAdmin({
      bootstrapSecret,
      fullName,
      email,
      ...(rawPhone ? { phone: rawPhone } : {}),
      password,
    });

    console.info("\nSUPER_ADMIN account created successfully.");
    console.info(`Account ID: ${result.user.id}`);
    console.info(`Email:      ${result.user.email}`);
    console.info(`Role:       ${result.user.role}`);
    console.info(
      "\nNext step: Remove SUPER_ADMIN_BOOTSTRAP_SECRET from your .env.local file and sign in at /login/admin."
    );
  } catch (error) {
    if (error instanceof AppError) {
      console.error(`\nBootstrap failed [${error.code}]: ${error.message}`);
      if (error.details && error.details.length > 0) {
        for (const detail of error.details) {
          console.error(
            `- ${detail.field ? `${detail.field}: ` : ""}${detail.message}`
          );
        }
      }
    } else {
      console.error("\nBootstrap failed due to an unexpected error.");
    }
    process.exitCode = 1;
  } finally {
    rl.close();
    await disconnectPrisma();
  }
}

void main();
