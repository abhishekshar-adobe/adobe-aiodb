# Best Practices & Code Quality

This project follows strict code quality standards enforced through automated checks.

## Tools & Configurations

### 1. **ESLint** - Code Linting

- Configuration: `.eslintrc.json`
- Rules: ESLint recommended + Jest + Prettier integration
- Run manually: `npm run lint`
- Auto-fix: `npm run lint:fix`

### 2. **Prettier** - Code Formatting

- Configuration: `.prettierrc.json`
- Run manually: `npm run format`
- Check formatting: `npm run format:check`

### 3. **Husky** - Git Hooks

Git hooks automatically run checks before commits and pushes:

#### Pre-commit Hook

- Runs `lint-staged` on staged files
- Automatically formats and lints changed files
- Runs tests for affected files

#### Commit-msg Hook

- Validates commit messages using Commitlint
- Enforces conventional commit format

#### Pre-push Hook

- Runs full test suite before pushing

### 4. **lint-staged** - Staged Files Processing

Automatically processes staged files:

- JavaScript files: ESLint → Prettier → Jest
- JSON/Markdown: Prettier

### 5. **Commitlint** - Commit Message Convention

Configuration: `commitlint.config.js`

**Commit Message Format:**

```
<type>(<scope>): <subject>

<body>

<footer>
```

**Types:**

- `feat`: New feature
- `fix`: Bug fix
- `docs`: Documentation changes
- `style`: Code formatting
- `refactor`: Code refactoring
- `test`: Test changes
- `chore`: Maintenance tasks
- `perf`: Performance improvements
- `ci`: CI/CD changes
- `build`: Build system changes

**Examples:**

```bash
git commit -m "feat: add new check-api action"
git commit -m "fix: resolve authentication error in generic action"
git commit -m "docs: update README with deployment instructions"
```

## NPM Scripts

| Script                  | Description                           |
| ----------------------- | ------------------------------------- |
| `npm test`              | Run all tests                         |
| `npm run test:coverage` | Run tests with coverage report        |
| `npm run lint`          | Check code for linting errors         |
| `npm run lint:fix`      | Auto-fix linting errors               |
| `npm run format`        | Format all files                      |
| `npm run format:check`  | Check if files are formatted          |
| `npm run validate`      | Run all checks (format + lint + test) |

## CI/CD Integration

### Pull Request Checks

On every PR, the following checks run:

1. ✅ Code formatting validation
2. ✅ ESLint checks
3. ✅ Full test suite
4. ✅ Build verification

### Deployment Workflow

On push to main:

1. ✅ All PR checks
2. ✅ Deploy to Adobe I/O Runtime

## Development Workflow

### Making Changes

1. **Create a feature branch:**

   ```bash
   git checkout -b feat/your-feature-name
   ```

2. **Make your changes and stage them:**

   ```bash
   git add .
   ```

3. **Commit (pre-commit hook runs automatically):**

   ```bash
   git commit -m "feat: your feature description"
   ```

   - lint-staged will format and lint staged files
   - Tests for affected files will run
   - Commit message will be validated

4. **Push (pre-push hook runs automatically):**

   ```bash
   git push origin feat/your-feature-name
   ```

   - Full test suite runs before push

5. **Create a Pull Request:**
   - CI/CD checks will run automatically
   - All checks must pass before merging

### Skipping Hooks (Use with caution)

If you need to skip hooks temporarily:

```bash
# Skip pre-commit and commit-msg hooks
git commit --no-verify -m "your message"

# Skip pre-push hook
git push --no-verify
```

**⚠️ Warning:** Only skip hooks when absolutely necessary. CI checks will still run on PRs.

## Manual Validation

Before pushing, you can manually validate your changes:

```bash
npm run validate
```

This runs:

1. Prettier format check
2. ESLint
3. Full test suite

## IDE Integration

### VS Code

Install these extensions:

- **ESLint** (`dbaeumer.vscode-eslint`)
- **Prettier** (`esbenp.prettier-vscode`)

Add to your `.vscode/settings.json`:

```json
{
  "editor.formatOnSave": true,
  "editor.defaultFormatter": "esbenp.prettier-vscode",
  "editor.codeActionsOnSave": {
    "source.fixAll.eslint": true
  }
}
```

## Security Best Practices

1. ✅ Never commit `.env` files (already in .gitignore)
2. ✅ Use GitHub Secrets for sensitive data in CI/CD
3. ✅ Regularly update dependencies: `npm audit fix`
4. ✅ Review dependency vulnerabilities: `npm audit`

## Testing Standards

- Write tests for all new actions
- Maintain test coverage above 80%
- Use meaningful test descriptions
- Mock external dependencies
- Follow AAA pattern: Arrange, Act, Assert

## Code Review Checklist

Before requesting review:

- [ ] All tests pass locally
- [ ] Code is formatted (Prettier)
- [ ] No ESLint errors or warnings
- [ ] Commit messages follow convention
- [ ] Documentation updated if needed
- [ ] No console.log statements (use logger)
- [ ] Secrets not committed

## Troubleshooting

### Husky hooks not running

```bash
npm run prepare
chmod +x .husky/*
```

### ESLint/Prettier conflicts

```bash
npm run lint:fix
npm run format
```

### Failed tests blocking commit

Fix the tests or use `--no-verify` (not recommended)

### Commit message rejected

Follow the conventional commit format with proper type prefix
