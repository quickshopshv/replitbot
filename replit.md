# Overview

This is a Telegram bot built with Grammy (a modern Telegram bot framework for TypeScript/JavaScript). The bot provides basic functionality including command handling for `/start` and `/help` commands, and echo functionality that responds to text messages by repeating them back to the user. The project is set up as a Node.js application with TypeScript support and includes both development and production build configurations.

# User Preferences

Preferred communication style: Simple, everyday language.

# System Architecture

## Bot Framework
- **Grammy Framework**: Uses Grammy as the primary Telegram bot framework, which provides a modern, type-safe API for building Telegram bots
- **Command System**: Implements a command-based architecture with handlers for `/start` and `/help` commands
- **Message Processing**: Uses event-driven message handling for text messages with echo functionality

## Runtime Environment
- **Node.js with TypeScript**: Built on Node.js runtime with full TypeScript support for type safety and modern JavaScript features
- **Development Workflow**: Configured with ts-node for direct TypeScript execution during development
- **Build Process**: Includes TypeScript compilation to JavaScript for production deployment

## Configuration Management
- **Environment Variables**: Bot token management through dotenv for secure credential handling
- **TypeScript Configuration**: Comprehensive tsconfig.json with ES2020 target, strict mode, and proper module resolution
- **Package Management**: Uses npm with clearly defined scripts for development, building, and deployment

## Error Handling
- **Graceful Startup**: Bot validates required environment variables at startup and exits gracefully if missing
- **Token Validation**: Ensures BOT_TOKEN is present before attempting to initialize the bot instance

## Development Tools
- **Hot Reload**: Development script uses ts-node for immediate code execution without manual compilation
- **Type Safety**: Full TypeScript integration with @types/node for Node.js API types
- **Build Pipeline**: Separate build and serve commands for production deployment

# External Dependencies

## Core Dependencies
- **Grammy Bot Framework**: Primary dependency for Telegram bot functionality and API integration
- **Dotenv**: Environment variable management for secure configuration handling
- **Node.js Runtime**: JavaScript runtime environment for server-side execution

## Development Dependencies
- **TypeScript Compiler**: Type checking and compilation to JavaScript
- **ts-node**: Direct TypeScript execution for development workflow
- **Node.js Types**: Type definitions for Node.js APIs and built-in modules

## External Services
- **Telegram Bot API**: Integration with Telegram's Bot API for message handling and bot operations
- **Environment Configuration**: Requires BOT_TOKEN environment variable for Telegram API authentication

## Legacy Files
The repository contains some Deno-related files (.deno directory and lock.json) which appear to be remnants from a previous implementation or template, but the current active implementation is Node.js-based using the package.json configuration.