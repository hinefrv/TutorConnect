"""Fetches the configured model ahead of time: python download_model.py"""

import engine

print(f"Model '{engine.MODEL_NAME}' is ready at {engine.fetch_model()}")


try:
    import text_tools

    text_tools._load()
    print(f"Embedding model {text_tools.MODEL_ID} is ready")
except Exception as error:
    print(f"Embedding model not fetched: {type(error).__name__}")
