"""Gunicorn settings. Everything can be overridden with environment variables."""
import os

# The model predicts one row per request; OpenMP thread fan-out only adds overhead on a
# small shared CPU. Set before the app (and scikit-learn) is imported.
os.environ.setdefault('OMP_NUM_THREADS', '1')

bind = f"0.0.0.0:{os.environ.get('PORT', '8000')}"
workers = int(os.environ.get('WEB_CONCURRENCY', '1'))  # free tiers have ~512 MB RAM
# Threads let one slow request not block the others without a second copy of the model in memory
worker_class = 'gthread'
threads = int(os.environ.get('WEB_THREADS', '4'))
timeout = 60
# With >1 worker, load data/model once in the master and fork so workers share memory.
# With a single worker preloading just keeps an idle master process around, so skip it.
preload_app = workers > 1
accesslog = '-'
errorlog = '-'
